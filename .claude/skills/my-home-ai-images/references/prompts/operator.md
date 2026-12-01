# operator@1

What `scripts/ai-image.sh` sends to `codex exec`: Codex makes exactly one call of its image tool with the kind's
prompt. `{{paths}}` is the JSON list of the attached source files, `{{prompt}}` the kind's filled template.

```text
Generate exactly one image with the built-in image_gen tool, then stop.

- Call image_gen exactly once. Pass referenced_image_paths {{paths}} and, as its prompt, the text between the markers, verbatim.
- Do not run shell commands, do not read or write files, do not use any other tool. Do not copy or move the result.
- Never call image_gen a second time, also not when the result looks imperfect.
- Then answer with exactly one line: OK if the tool returned an image, REFUSED: <reason> if the tool or you refuse, FAILED: <reason> otherwise.
- Do not describe the image or the place it shows.

---PROMPT---
{{prompt}}
---END---
```
