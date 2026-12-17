import argparse
import json
import os
import shutil
import sys
from datetime import datetime, timedelta
from pathlib import Path

sys.stdout.reconfigure(encoding='utf-8', errors='replace')
sys.stderr.reconfigure(encoding='utf-8', errors='replace')


def week_label(iso_date: str) -> str:
    day = datetime.fromisoformat(iso_date.replace('Z', '+00:00')).date()
    monday = day - timedelta(days=day.weekday())
    sunday = monday + timedelta(days=6)
    return f'Week {day.isocalendar()[1]} ({monday.strftime("%b %d")} - {sunday.strftime("%b %d")})'


def parse_args():
    parser = argparse.ArgumentParser(
        description='Transcribe recordings into a markdown engineering notebook.'
    )
    parser.add_argument(
        '--root',
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help='project root containing data/ and uploads/ (default: repo root)',
    )
    parser.add_argument(
        '--language',
        default='cs',
        help='spoken language ISO code (default: cs, use "en" for English)',
    )
    parser.add_argument(
        '--model',
        default='small',
        help='whisper model size: tiny, base, small, medium, large-v3 (default: small)',
    )
    parser.add_argument(
        '--output',
        default='notebook.md',
        help='output markdown file (default: notebook.md in the project root)',
    )
    parser.add_argument(
        '--refresh',
        action='store_true',
        help='re-transcribe everything, ignoring the cache',
    )
    parser.add_argument(
        '--transcribe-one',
        metavar='FILE',
        type=Path,
        help='transcribe a single audio file, print JSON and exit (used by the server)',
    )
    parser.add_argument(
        '--ai',
        metavar='FILE',
        help='also write a structured JSON export (for offline post-processing)',
    )
    return parser.parse_args()


def load_cache(root: Path) -> dict:
    cache_file = root / 'data' / 'transcribe-cache.json'
    if cache_file.exists():
        return json.loads(cache_file.read_text(encoding='utf-8'))
    return {}


def save_cache(root: Path, cache: dict):
    cache_file = root / 'data' / 'transcribe-cache.json'
    cache_file.write_text(json.dumps(cache, ensure_ascii=False, indent=2), encoding='utf-8')


def transcribe(model, audio_path: Path, language: str, on_progress=None) -> str:
    segments, info = model.transcribe(str(audio_path), language=language, vad_filter=True, beam_size=1)
    if on_progress and info.duration:
        print(f'DURATION {int(info.duration)}s', file=sys.stderr, flush=True)
    parts = []
    duration = info.duration or 0
    last_pct = -1
    for segment in segments:
        parts.append(segment.text.strip())
        if on_progress and duration:
            pct = min(99, int(segment.end / duration * 100))
            if pct != last_pct:
                last_pct = pct
                on_progress(pct)
    return '\n'.join(parts)


def report_progress(pct: int):
    print(f'PROGRESS {pct}', file=sys.stderr, flush=True)


def load_model(model_size: str):
    try:
        from faster_whisper import WhisperModel
    except ImportError:
        sys.exit('faster-whisper is not installed: pip install -r tools/requirements.txt')
    return WhisperModel(model_size, device='cpu', compute_type='int8', cpu_threads=min(4, os.cpu_count() or 4))


def transcribe_one(file_path: Path, model_size: str, language: str):
    model = load_model(model_size)
    text = transcribe(model, file_path, language, on_progress=report_progress)
    print(json.dumps({'transcript': text}, ensure_ascii=False))


def build_section(rec: dict, transcript: str, image_dir: Path, uploads_dir: Path) -> str:
    lines = [
        f"### {rec['name']}",
        '',
        f"- **Category:** {rec['category']}",
        f"- **Recorded:** {rec['timestamp']}",
    ]
    if rec.get('type') and rec['type'] != 'other':
        lines.append(f"- **Type:** {rec['type']}")
    people = rec.get('people') or []
    if people:
        lines.append(f"- **People:** {', '.join(people)}")
    if rec.get('note'):
        lines.append(f"- **Note:** {rec['note']}")
    photos = rec.get('photos') or []
    if photos:
        lines.append('- **Photos:**')
        for photo in photos:
            shutil.copy2(uploads_dir / photo, image_dir / photo)
            lines.append(f'  ![photo]({image_dir.name}/{photo})')
    lines += ['', transcript or '_(no transcript)_', '']
    return '\n'.join(lines)


def build_ai_export(recordings: list, cache: dict) -> dict:
    return {
        'generated_at': datetime.now().isoformat(),
        'recordings': [
            {
                'name': rec['name'],
                'category': rec['category'],
                'type': rec.get('type', 'other'),
                'people': rec.get('people') or [],
                'timestamp': rec.get('timestamp'),
                'week': week_label(rec['timestamp']) if rec.get('timestamp') else None,
                'note': rec.get('note', ''),
                'photos': rec.get('photos') or [],
                'transcript': cache.get(rec['filename'], ''),
            }
            for rec in sorted(recordings, key=lambda r: r.get('timestamp', ''))
        ],
    }


def main():
    args = parse_args()
    if args.transcribe_one:
        if not args.transcribe_one.exists():
            print(json.dumps({'error': 'file not found'}))
            sys.exit(1)
        transcribe_one(args.transcribe_one, args.model, args.language)
        return

    root = args.root
    meta_file = root / 'data' / 'recordings.json'
    uploads_dir = root / 'uploads'
    if not meta_file.exists():
        sys.exit(f'no recordings metadata at {meta_file}')
    recordings = json.loads(meta_file.read_text(encoding='utf-8'))
    if not recordings:
        print('no recordings yet, nothing to do')
        return

    cache = {} if args.refresh else load_cache(root)
    pending = [
        rec for rec in recordings
        if rec['filename'] not in cache and (uploads_dir / rec['filename']).exists()
    ]
    if pending:
        print(f'loading model "{args.model}" (first run downloads it)...')
        model = load_model(args.model)
        for rec in pending:
            audio_path = uploads_dir / rec['filename']
            print(f"transcribing {rec['name']}...")
            text = transcribe(model, audio_path, args.language)
            if text.strip():
                cache[rec['filename']] = text
                save_cache(root, cache)
            else:
                print(f"warning: nothing understood in '{rec['name']}' (empty or non-speech audio), will retry next run")
    else:
        print('all recordings found in cache, building notebook...')

    image_dir = root / 'notebook-images'
    image_dir.mkdir(exist_ok=True)
    sections = {}
    for rec in sorted(recordings, key=lambda r: r.get('timestamp', '')):
        transcript = cache.get(rec['filename'])
        if transcript is None:
            transcript = ''
            if not (uploads_dir / rec['filename']).exists():
                print(f"skipped (file missing): {rec['name']}")
        sections.setdefault(rec['category'], []).append(
            (week_label(rec['timestamp']) if rec.get('timestamp') else 'Unknown week',
             rec, build_section(rec, transcript, image_dir, uploads_dir))
        )

    out = ['# Engineering Notebook', '']
    for category in sorted(sections):
        out += [f'## {category}', '']
        current_week = None
        for week, _rec, section in sections[category]:
            if week != current_week:
                out += [f'### {week}', '']
                current_week = week
            out += [section.replace('### ', '#### ', 1)]
    (root / args.output).write_text('\n'.join(out), encoding='utf-8')
    if args.ai:
        export = build_ai_export(recordings, cache)
        (root / args.ai).write_text(json.dumps(export, ensure_ascii=False, indent=2), encoding='utf-8')
        print(f'wrote AI export -> {root / args.ai}')
    total = sum(len(v) for v in sections.values())
    print(f'wrote {args.output} with {total} entries -> {root / args.output}')


if __name__ == '__main__':
    main()
