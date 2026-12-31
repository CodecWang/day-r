# UI writing

Use the same wording for an action in a menu, tooltip and accessible name.
Write for each language rather than translating punctuation word for word.
Keep messages in the [web catalogs](../../apps/web/src/messages/).

## References and exact input

| Context | 简体中文 | English |
| --- | --- | --- |
| Standalone title | 咖啡时间☕️ | 咖啡时间☕️ |
| Name in a message | 已置顶「咖啡时间☕️」 | Pinned “咖啡时间☕️” |
| Button in instructions | 点击「应用」后生效。 | Changes take effect when you click “Apply”. |
| Exact confirmation | 请输入「DELETE」以确认 | Type “DELETE” to confirm |
| Label and value | 地点：苏州 | Place: Suzhou |
| Count | 文件（3） | Files (3) |

- Quote names, filenames, paths, search terms and confirmation text embedded
  in prose. Match the exact label when referring to a control. Quote a menu
  path as one unit, e.g. “Trash → More actions → File operation history”.
- Put quotes around the placeholder in the translation, never inside the
  value. The quotes are not input: enter `DELETE`, not `“DELETE”`. Preserve
  case, punctuation, spaces and emoji in user content.
- Don't add quotes to standalone values, label–value pairs, counts, dates,
  units or keyboard shortcuts. Keep code, commands and copyable values
  literal; never apply a global smart-quote transformation.

## Punctuation and tone

- Use Chinese `「」` and full-width `，。：（）？`. Do not put spaces
  around Chinese punctuation. Separate Chinese text from Latin words and
  numbers with a space, e.g. `AI 模型`, `3 张照片`. Preserve `1:1` and `?` keys.
- Use English sentence case, `“…”` for references and `’` in contractions
  and possessives. Keep punctuation that isn't part of a quoted value
  outside its closing mark. Use a space after a colon and before a parenthesis.
- Use `…` instead of three dots. Avoid exclamation marks. Omit terminal
  periods on headings, buttons, labels and short success notices. Punctuate
  complete instructions and error sentences.

## Checks

The [catalog test](../../apps/web/specs/messages.spec.ts) checks paired keys,
ICU argument names (including branches), quotation marks and quoted placeholders.
Review meaning, control names, sentence endings and line wrapping in context.
