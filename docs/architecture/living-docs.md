# Documents that stay true

## Which document says what

- The agents' instructions at the root (`CLAUDE.md`, `AGENTS.md`): how to work in
  the repository. Short, under 150 lines, with links to the rest.
- The specification: what the product does, and its requirements.
- `docs/decisions/ADR-<number>-<name>.md`: one record for each choice that is hard
  to go back on, or that departs from the specification: context, decision,
  alternatives rejected and why, consequences.
- `docs/GLOSSARY.md`: the words of the domain, spelled as in the code.
- A short README in each package or module: what it offers, and what always holds.

## Rules

- Documents change in the same delivery as the code. A change of behaviour, of a
  contract, of a schema or of a command is not finished without them.
- One fact in one place; elsewhere, a link.
- A document that no longer matches is a defect: correct it, or record why.
- Documents describe the present. History is in git.
- A decision that is replaced stays, and links to the one that replaces it.
- Written to be read in parts: the root is short, and each part is read only when
  the work touches it.

## Done when

- Links and commands in the documents changed still work.
- A new choice that is hard to go back on has its record.
