# Practices

- Every change keeps the app building and its tests passing on every
  supported operating system.
- The user interface code never gets direct access to the operating
  system; it goes through a narrow, checked interface.
- Windows work with the keyboard, high contrast and screen readers.
- Everything stored in the repository (code, comments, commit messages,
  documentation, specification, decision records and task titles) is in
  formal English. What is written to people about the work is in Italian.

## The specification

`docs/SPEC.md` says what this project must do. Read the parts your work touches. When
your change alters what it says, change it too, in the same delivery.

Use the technologies and follow the architecture it gives. A new choice that is
hard to go back on, such as another technology, a dependency the project will
lean on or a different structure, is recorded the way it says, in the same
delivery as the code.

How software like this is built well is in these files. Read those your work
touches, and follow them; where the specification says otherwise, it wins. One
that no longer fits is changed, with a decision record.

- `docs/architecture/desktop-app.md`
- `docs/architecture/living-docs.md`
- `docs/architecture/trust-boundaries.md`
