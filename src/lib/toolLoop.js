// I passaggi con gli strumenti: le scelte del progetto ('' o assente: nessuna) sopra quelle generali.

/** → { toolReasoning, maxToolSteps, autoContinue, autoContinueSeconds } come valgono nel progetto. `maxToolSteps` può mancare. */
export function resolveToolLoop(general, project) {
  return {
    toolReasoning: project?.toolReasoning || general?.toolReasoning || 'reduced',
    maxToolSteps: project?.maxToolSteps || general?.maxToolSteps,
    autoContinue: project?.autoContinue ? project.autoContinue === 'on' : Boolean(general?.autoContinue),
    autoContinueSeconds: project?.autoContinueSeconds || general?.autoContinueSeconds || 20,
  }
}

/** La scelta da salvare nel progetto: tornare al valore generale la toglie, così il progetto riprende a seguirlo. */
export function toolLoopChoice(general, key, value) {
  if (value === resolveToolLoop(general)[key]) return ''
  return key === 'autoContinue' ? (value ? 'on' : 'off') : value
}
