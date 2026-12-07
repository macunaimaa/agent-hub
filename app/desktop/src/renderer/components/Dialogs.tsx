import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { VStack } from '@astryxdesign/core/VStack'
import { useEffect, useState } from 'react'
import type { Settings } from '@shared/ipc'
import { PROJECT_PALETTE, hexToRgbInt, projectColor, rgbIntToHex } from '../domain/colors'
import { reload, setAppearance, useApp } from '../state/store'

export function AppearanceDialog({ project, onClose }: { project: string; onClose: () => void }) {
  const appearance = useApp((s) => s.appearances[project])
  const [name, setName] = useState(appearance?.name ?? project)
  const [color, setColor] = useState(appearance?.rgb === undefined ? projectColor(project) : rgbIntToHex(appearance.rgb))
  const [custom, setCustom] = useState(appearance?.rgb !== undefined)
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={440} purpose="form">
      <DialogHeader title="Project name and color" subtitle={project} onOpenChange={(o) => !o && onClose()} />
      <VStack gap={4} padding={4}>
        <TextInput label="Display name" value={name} onChange={setName} />
        <VStack gap={1.5}>
          <Text size="sm" weight="semibold">
            Project color
          </Text>
          <HStack gap={2} align="center" wrap="wrap">
            {PROJECT_PALETTE.map((c) => (
              <button
                key={c}
                type="button"
                className="ah-swatch"
                aria-label={`Color ${c}`}
                data-selected={color.toLowerCase() === c.toLowerCase() || undefined}
                style={{ background: c }}
                onClick={() => (setColor(c), setCustom(true))}
              />
            ))}
            <input className="ah-color-input" type="color" aria-label="Custom color" value={color} onChange={(e) => (setColor(e.target.value), setCustom(true))} />
          </HStack>
        </VStack>
        <HStack gap={2}>
          <Button
            variant="ghost"
            label="Restore default"
            onClick={() => {
              setName(project)
              setColor(projectColor(project))
              setCustom(false)
            }}
          />
          <span className="ah-grow" />
          <Button variant="ghost" label="Cancel" onClick={onClose} />
          <Button
            variant="primary"
            label="Save"
            onClick={() => {
              setAppearance(project, name, custom ? hexToRgbInt(color) : undefined)
              onClose()
            }}
          />
        </HStack>
      </VStack>
    </Dialog>
  )
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const info = useApp((s) => s.info)
  const [settings, setSettings] = useState<Settings | null>(null)
  useEffect(() => void window.hub.getSettings().then(setSettings), [])
  if (!settings) return null
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={520} purpose="form">
      <DialogHeader title="Settings" subtitle={`Agent Hub ${info?.version ?? ''}`} onOpenChange={(o) => !o && onClose()} />
      <VStack gap={4} padding={4}>
        <TextInput
          label="Hub folder"
          description={`Empty uses $HUB_DIR or ~/hub. Now: ${info?.hubDir ?? ''}`}
          placeholder="~/hub"
          value={settings.hubDir}
          onChange={(hubDir) => setSettings({ ...settings, hubDir })}
        />
        <TextInput
          label="Python"
          description={`Empty detects it (${info?.platform === 'win32' ? 'py -3, then python' : 'python3, then python'}). Now: ${info?.python ?? ''}`}
          placeholder="python3"
          value={settings.pythonPath}
          onChange={(pythonPath) => setSettings({ ...settings, pythonPath })}
        />
        <HStack gap={2} hAlign="end">
          <Button variant="ghost" label="Cancel" onClick={onClose} />
          <Button
            variant="primary"
            label="Save"
            onClick={() => {
              void window.hub.setSettings(settings).then(async () => {
                await reload()
                onClose()
              })
            }}
          />
        </HStack>
      </VStack>
    </Dialog>
  )
}
