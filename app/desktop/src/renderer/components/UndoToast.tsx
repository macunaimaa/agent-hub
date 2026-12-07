import { Button } from '@astryxdesign/core/Button'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { useApp } from '../state/store'
import { CheckCircle2 } from './icons'

export function UndoToast({ text, undoable, onUndo }: { text: string; undoable: boolean; onUndo: () => void }) {
  const hasChange = useApp((s) => s.lastChange !== null)
  const mac = navigator.platform.includes('Mac')
  return (
    <HStack gap={3} align="center">
      <HStack gap={1.5} align="center">
        <Icon icon={CheckCircle2} size="md" color="success" />
        <Text weight="semibold">{text}</Text>
      </HStack>
      {undoable && hasChange && (
        <Button variant="ghost" size="sm" label="Undo" tooltip={`Back to the previous state (${mac ? '⌘Z' : 'Ctrl+Z'})`} onClick={onUndo} />
      )}
    </HStack>
  )
}
