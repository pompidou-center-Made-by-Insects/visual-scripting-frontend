import { catalogByCategory, categoryLabels, type NodeType } from '../script'

/** The Node catalog, grouped by category. Start is not offered: every Script already has its one. */
export function CatalogPanel(props: { onAdd: (type: NodeType) => void }) {
  return (
    <aside className="catalog">
      <h2>Nodes</h2>
      {catalogByCategory().map(({ category, definitions }) => {
        const addable = definitions.filter((definition) => definition.userManaged)
        if (addable.length === 0) return null
        return (
          <section key={category}>
            <h3>{categoryLabels[category]}</h3>
            {addable.map((definition) => (
              <button key={definition.type} type="button" onClick={() => props.onAdd(definition.type)}>
                {definition.label}
              </button>
            ))}
          </section>
        )
      })}
      <p className="hint">
        Drag from a Node's output to the next Node's input to wire them. Select a Node and press Delete to remove it.
        Ctrl+click selects several; Ctrl+C and Ctrl+V copy and paste them.
      </p>
    </aside>
  )
}
