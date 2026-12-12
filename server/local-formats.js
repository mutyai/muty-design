export const textExtensions = new Set([
  ".txt", ".text", ".md", ".markdown", ".mdx", ".rst", ".html", ".htm",
  ".json", ".jsonl", ".ndjson", ".json5", ".csv", ".tsv", ".iif", ".xml",
  ".yaml", ".yml", ".toml", ".ini", ".cfg", ".conf", ".config", ".log",
  ".tex", ".bib", ".sql", ".py", ".r", ".js", ".mjs", ".cjs", ".jsx",
  ".ts", ".tsx", ".css", ".scss", ".sass", ".less", ".vue", ".svelte",
  ".astro", ".c", ".h", ".cc", ".cpp", ".hpp", ".cs", ".java", ".go",
  ".rs", ".rb", ".php", ".swift", ".kt", ".kts", ".sh", ".zsh", ".bash",
  ".ps1", ".bat", ".lua", ".pl", ".ipynb", ".srt", ".vtt", ".ics", ".vcf",
  ".properties", ".graphql", ".gql", ".proto", ".diff", ".patch", ".dockerfile",
]);
export const imageExtensions = new Set([
  ".png", ".jpg", ".jpeg", ".jpe", ".jfif", ".webp", ".gif", ".avif",
  ".tif", ".tiff", ".bmp", ".dib", ".svg", ".heic", ".heif", ".ico",
  ".icns", ".jp2", ".j2k", ".psd", ".tga", ".ppm", ".pgm", ".pbm", ".pnm",
]);
export const documentExtensions = new Set([
  ".pdf", ".doc", ".docx", ".docm", ".dot", ".dotx", ".rtf", ".odt",
  ".ppt", ".pptx", ".pptm", ".pps", ".ppsx", ".pot", ".potx", ".odp",
  ".xls", ".xlsx", ".xlsm", ".xlsb", ".xlt", ".xltx", ".ods",
  ".epub", ".eml", ".mht", ".mhtml",
]);
export const localExtensions = new Set([...textExtensions, ...imageExtensions, ...documentExtensions]);
export const localFormatSummary = "PDF, Word (DOC/DOCX), PowerPoint (PPT/PPTX), Excel (XLS/XLSX), OpenDocument, RTF, EPUB, text, code, and common image formats";
export const localImportLimits = { documentMB: 100, imageMB: 20, textMB: 20 };
