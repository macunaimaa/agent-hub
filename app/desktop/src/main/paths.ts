import { realpathSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

export function isInside(root: string, candidate: string): boolean {
  const rel = relative(root, candidate)
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))
}


/** True when `path` resolves inside one of the hub folders (symlinks followed). */
export function isInsideHub(roots: string[], path: string): boolean {
  try {
    const file = realpathSync(resolve(path))
    return roots.some((root) => {
      try {
        return isInside(realpathSync(root), file)
      } catch {
        return false
      }
    })
  } catch {
    return false
  }
}
