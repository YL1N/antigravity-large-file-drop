# Local File Path References (`[本地文件引用]` / `[Local file]`)

When the user drops, pastes, or selects a file that exceeds Antigravity's inline attachment limits (>10 MB general, >1 MB text, >20 MB audio), a folder, or a non-inline Office/data/archive format, `antigravity-large-file-drop` inserts a Claude-Code-style local path line such as:

`[本地文件引用] /abs/path/to/file.pdf (28.4 MB)` or `[Local file] /abs/path/to/data.csv (45.0 MB)`

Handle these references directly on disk using local tools — never claim the file was not uploaded:
- **Large text/code/logs**: inspect with `read_file` using `StartLine`/`EndLine` ranges or `run_command` (`wc -l`, `head`, `tail`, `rg`). Never dump megabytes of raw text into stdout.
- **Large PDFs (>10 MB)**: inspect page count, outline, and targeted text/pages locally via Python (`pymupdf` / `pdftotext` / `pdftoppm` for specific pages).
- **Office docs (`.docx`, `.xlsx`, `.pptx`)**: extract structure/text/tables locally via Python (`python-docx`, `openpyxl`, `python-pptx`, `zipfile`).
- **Large datasets / archives / checkpoints (`.csv`, `.parquet`, `.npz`, `.zip`, `.sqlite`)**: inspect schema, shapes, summary statistics, or archive contents via Python/CLI tools.
