import type { Problem } from '../analyser/problems'

/** The problems list, live from the Analyser: errors, which block export, apart from warnings, which do not. */
export function ProblemsPanel(props: { problems: Problem[] }) {
  const errors = props.problems.filter((problem) => problem.severity === 'error')
  const warnings = props.problems.filter((problem) => problem.severity === 'warning')

  return (
    <aside className="problems">
      <h2>Problems</h2>
      {props.problems.length === 0 && <p className="hint">No problems. The Script is ready to export.</p>}
      <ProblemGroup
        severity="error"
        title="Errors"
        note="Fix these before exporting."
        problems={errors}
      />
      <ProblemGroup
        severity="warning"
        title="Warnings"
        note="These do not stop the export."
        problems={warnings}
      />
    </aside>
  )
}

function ProblemGroup(props: { severity: Problem['severity']; title: string; note: string; problems: Problem[] }) {
  if (props.problems.length === 0) return null
  return (
    <section className={`problem-group ${props.severity}`}>
      <h3>
        {props.title} ({props.problems.length})
      </h3>
      <p className="hint">{props.note}</p>
      <ul>
        {props.problems.map((problem, index) => (
          <li key={`${problem.kind}:${problem.nodeId ?? ''}:${index}`}>{problem.message}</li>
        ))}
      </ul>
    </section>
  )
}
