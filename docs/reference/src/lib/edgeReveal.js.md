# src/lib/edgeReveal.js

Source: [`src/lib/edgeReveal.js`](../../../../src/lib/edgeReveal.js)

How the synapses of the projects network appear. The links arrive together, after the bubbles; instead of lighting up at once, the new ones grow one after another, in the order given (the strongest first). Each takes 900 ms, starting 140 ms after the previous one; with many links the starts are packed within 2.4 s.

`createEdgeReveal()`:

- `progress(keys, now)`: the synapses present now and the time in milliseconds; returns how much each has grown (0-1). One already shown stays whole; one that disappears and comes back grows again.
- `reset()`: forgets everything (another workspace).

With "reduce motion" the graph does not use it: the links are there at once.
