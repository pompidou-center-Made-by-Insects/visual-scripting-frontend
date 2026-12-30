import {
  addBranch,
  addCocoon,
  defaultBranchName,
  defaultCocoonName,
  nodesTargeting,
  placeCocoon,
  removeBranch,
  removeLastCocoon,
  renameBranch,
  renameCocoon,
  type Script,
  type Target,
} from '../script'
import { useScript, type ScriptStore } from './store'

/**
 * Mobile Setup: how many Cocoons the Mobile has, its Branches and which
 * Cocoons each holds, and what they are called. It sits outside the canvas;
 * the Target lists on Nodes follow it.
 */
export function MobileSetupPanel(props: { store: ScriptStore }) {
  const { store } = props
  const { mobile } = useScript(store)

  const cocoonLabel = (index: number) => mobile.cocoons[index]?.name.trim() || defaultCocoonName(index)
  const branchLabel = (index: number) => mobile.branches[index]?.name.trim() || defaultBranchName(index)

  const removeCocoon = () => {
    const index = mobile.cocoons.length - 1
    const last = mobile.cocoons[index]
    if (!last) return
    if (!confirmRemoval(store.get(), { kind: 'cocoon', cocoonId: last.id }, cocoonLabel(index))) return
    store.update(removeLastCocoon)
  }

  const removeBranchAt = (index: number) => {
    const branch = mobile.branches[index]
    if (!branch) return
    if (!confirmRemoval(store.get(), { kind: 'branch', branchId: branch.id }, branchLabel(index))) return
    store.update((script) => removeBranch(script, branch.id))
  }

  return (
    <section className="mobile-setup">
      <h2>Mobile Setup</h2>

      <div className="mobile-setup-heading">
        <h3>Cocoons ({mobile.cocoons.length})</h3>
        <button
          type="button"
          title="Remove the last Cocoon"
          aria-label="Remove the last Cocoon"
          disabled={mobile.cocoons.length === 0}
          onClick={removeCocoon}
        >
          −
        </button>
        <button type="button" title="Add a Cocoon" aria-label="Add a Cocoon" onClick={() => store.update(addCocoon)}>
          +
        </button>
      </div>
      <ol className="mobile-setup-names">
        {mobile.cocoons.map((cocoon, index) => (
          <li key={cocoon.id}>
            <span className="mobile-setup-number">{index + 1}</span>
            <input
              type="text"
              aria-label={`Name of Cocoon ${index + 1}`}
              value={cocoon.name}
              placeholder={defaultCocoonName(index)}
              onChange={(event) => store.update((script) => renameCocoon(script, cocoon.id, event.target.value), `rename:${cocoon.id}`)}
            />
          </li>
        ))}
      </ol>

      <div className="mobile-setup-heading">
        <h3>Branches ({mobile.branches.length})</h3>
        <button type="button" title="Add a Branch" aria-label="Add a Branch" onClick={() => store.update(addBranch)}>
          +
        </button>
      </div>
      {mobile.branches.map((branch, index) => (
        <div className="mobile-setup-branch" key={branch.id}>
          <div className="mobile-setup-branch-name">
            <span className="mobile-setup-number">{index + 1}</span>
            <input
              type="text"
              aria-label={`Name of Branch ${index + 1}`}
              value={branch.name}
              placeholder={defaultBranchName(index)}
              onChange={(event) => store.update((script) => renameBranch(script, branch.id, event.target.value), `rename:${branch.id}`)}
            />
            <button type="button" title={`Remove ${branchLabel(index)}`} onClick={() => removeBranchAt(index)}>
              Remove
            </button>
          </div>
          <div className="mobile-setup-holds">
            {mobile.cocoons.length === 0 && <span className="hint">The Mobile has no Cocoons.</span>}
            {mobile.cocoons.map((cocoon, cocoonIndex) => {
              const held = branch.cocoonIds.includes(cocoon.id)
              const elsewhere = mobile.branches.findIndex((b) => b.id !== branch.id && b.cocoonIds.includes(cocoon.id))
              return (
                <label
                  key={cocoon.id}
                  className={elsewhere === -1 || held ? undefined : 'elsewhere'}
                  title={
                    elsewhere === -1 || held
                      ? undefined
                      : `On ${branchLabel(elsewhere)}. Tick to move it to ${branchLabel(index)}.`
                  }
                >
                  <input
                    type="checkbox"
                    checked={held}
                    onChange={(event) =>
                      store.update((script) => placeCocoon(script, cocoon.id, event.target.checked ? branch.id : null))
                    }
                  />
                  {cocoonLabel(cocoonIndex)}
                </label>
              )
            })}
          </div>
        </div>
      ))}
      {mobile.branches.length === 0 && <p className="hint">The Mobile has no Branches.</p>}
    </section>
  )
}

/**
 * Whether to go ahead with removing a Cocoon or Branch. Asks the artist first
 * when Nodes still target it; otherwise there is nothing to lose.
 */
function confirmRemoval(script: Script, target: Target, label: string): boolean {
  const count = nodesTargeting(script, target).length
  if (count === 0) return true
  const nodes = count === 1 ? '1 Node still targets it' : `${count} Nodes still target it`
  const each = count === 1 ? 'That Node' : 'Each of those Nodes'
  return window.confirm(
    `Remove “${label}”? ${nodes}. ${each} will have an error (“Target no longer exists”), and the Animation cannot be exported, until it is given another Target.`,
  )
}
