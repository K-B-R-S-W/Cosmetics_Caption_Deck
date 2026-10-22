# Font inventory tools

Run the inventory and cmap matrix from the repository root:

```powershell
npm run font:inventory
```

Generate a self-contained, offline glyph sheet for one local font binary:

```powershell
npm run font:glyph-sheet -- "Test/Fonts/FM-Fonts/FM-Abhaya.TTF"
```

An optional second argument selects the output HTML path. Without it, the tool
writes a hash-qualified file below `Test/evidence/glyph-sheets/`. Open that HTML
file directly in a browser; it embeds the selected local binary as a data URL,
uses no network resources, and is not part of the application or `public/`.
The sheet shows cmap presence only, not visual approval.
