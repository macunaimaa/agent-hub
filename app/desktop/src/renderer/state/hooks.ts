import { useToast } from '@astryxdesign/core/Toast'
import { createElement, useCallback } from 'react'
import type { RecordState } from '@shared/model'
import { STATUS_WORD } from '../domain/records'
import { getApp, setStatus, undoLastStatus } from './store'
import { UndoToast } from '../components/UndoToast'

/** Accept / leave pending / etc. with an optimistic update and an Undo toast (also Ctrl/Cmd+Z). */
export function useDecide() {
  const showToast = useToast()
  const flash = useCallback(
    (text: string, undoable: boolean) => {
      showToast({
        uniqueID: 'status-change',
        collisionBehavior: 'overwrite',
        isAutoHide: true,
        autoHideDuration: undoable ? 8000 : 2200,
        body: createElement(UndoToast, { text, undoable, onUndo: () => void undoAndTell() }),
      })
      async function undoAndTell() {
        if (await undoLastStatus()) flash('Undone', false)
      }
    },
    [showToast],
  )
  const decide = useCallback(
    async (gid: string, target: RecordState, verb: string) => {
      const label = STATUS_WORD[target]
      if (!label) return false
      const ok = await setStatus(gid, target, label)
      if (ok) flash(`${gid} ${verb}`, true)
      return ok
    },
    [flash],
  )
  const undo = useCallback(async () => {
    if (!getApp().lastChange) return
    if (await undoLastStatus()) flash('Undone', false)
  }, [flash])
  return { decide, undo }
}
