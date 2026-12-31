import { catalogByCategory, categoryLabels, type NodeType } from '../script'

/** The Node catalog, grouped by category. Start is not offered: every Script already has its one. */
export function CatalogPanel(props: { onAdd: (type: NodeType) => void }) {
  return (
    <aside className="catalog">
      <h2>Nodes</h2>
      {catalogByCategory().map(({ category, definitions }) => {
        const addable = definitions.filter((definition) => definition.userManaged)
        return (
          <section key={category}>
            <h3>{categoryLabels[category]}</h3>
            {addable.map((definition) => (
              <button key={definition.type} type="button" onClick={() => props.onAdd(definition.type)}>
                {definition.label}
              </button>
            ))}
            {addable.length === 0 && <p className="empty">Nothing here yet</p>}
          </section>
        )
      })}
      <p className="hint">
        Drag from a Node's output to the next Node's input to wire them. Drag from a Value Node's square socket to the
        square socket of a field to make that field random. Click a Node or a wire and press Delete to remove it.
        Where several wires share an input, click one first and then drag it off the input. Ctrl+click selects several
        Nodes; Ctrl+C, Ctrl+X and Ctrl+V copy, cut and paste them. Right-click a Node, a wire or the canvas for a menu of
        what can be done there. Drop a new wire on empty canvas to add a Node at its end.
        A Section keeps Nodes together: right-click to add one, drag it by its bar, and double-click the bar to fold it.
      </p>
    </aside>
  )
}
