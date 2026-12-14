import { Button } from '@astryxdesign/core/Button'
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog'
import { HStack } from '@astryxdesign/core/HStack'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import { VStack } from '@astryxdesign/core/VStack'
import { useEffect, useState } from 'react'
import type { Settings } from '@shared/ipc'
import type { ReportSize } from '@shared/workspace'
import { Selector } from '@astryxdesign/core/Selector'
import { Switch } from '@astryxdesign/core/Switch'
import { totalsLine } from '../domain/usage'
import { PROJECT_PALETTE, hexToRgbInt, projectColor, rgbIntToHex } from '../domain/colors'
import { addWorkspaceRoot, defaultName, reload, saveSettings, setAppearance, useApp } from '../state/store'

export function AppearanceDialog({ project, onClose }: { project: string; onClose: () => void }) {
  const appearance = useApp((s) => s.appearances[project])
  const [initials, setInitials] = useState(appearance?.initials ?? '')
  const [name, setName] = useState(appearance?.name ?? defaultName(project))
  const [color, setColor] = useState(appearance?.rgb === undefined ? projectColor(defaultName(project)) : rgbIntToHex(appearance.rgb))
  const [custom, setCustom] = useState(appearance?.rgb !== undefined)
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={440} purpose="form">
      <DialogHeader title="Project name and color" subtitle={project} onOpenChange={(o) => !o && onClose()} />
      <VStack gap={4} padding={4}>
        <TextInput label="Project initials (optional)" value={initials} onChange={v => setInitials(v.slice(0, 2))} />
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
              setName(defaultName(project))
              setColor(projectColor(defaultName(project)))
              setCustom(false)
            }}
          />
          <span className="ah-grow" />
          <Button variant="ghost" label="Cancel" onClick={onClose} />
          <Button
            variant="primary"
            label="Save"
            onClick={() => {
              setAppearance(project, name, custom ? hexToRgbInt(color) : undefined, initials)
              onClose()
            }}
          />
        </HStack>
      </VStack>
    </Dialog>
  )
}

/** What the app spent on Claude by itself, and the cap that stops its automatic calls for the day. */
function UsageSection({ settings, onChange }: { settings: Settings; onChange: (settings: Settings) => void }) {
  const usage = useApp((s) => s.usage)
  const [cap, setCap] = useState(String(settings.dailyCapUsd))
  return (
    <VStack gap={2}>
      <Text size="sm" weight="semibold">
        Claude spending by this app
      </Text>
      <Text size="sm" color="secondary">
        Daily reports and prompt titles call Claude Code on your plan. Your own sessions are not counted here.
      </Text>
      {usage && (
        <dl className="ah-usage-table">
          <dt>Today</dt>
          <dd>{totalsLine(usage.today)}</dd>
          <dt>Last 7 days</dt>
          <dd>{totalsLine(usage.week)}</dd>
          <dt>Reports</dt>
          <dd>{usage.byKind.report ? totalsLine(usage.byKind.report) : 'no calls'}</dd>
          <dt>Status</dt>
          <dd>{usage.capUsd > 0 && usage.today.costUsd >= usage.capUsd ? 'Cap reached: automatic reports and titles wait until tomorrow' : 'Under the daily cap'}</dd>
          <dt>Prompt titles</dt>
          <dd>{usage.byKind.titles ? totalsLine(usage.byKind.titles) : 'no calls'}</dd>
        </dl>
      )}
      <TextInput
        label="Daily cap in US dollars"
        description="Once reached, automatic reports and titles wait until tomorrow; the Write report button still works. 0 means no cap."
        value={cap}
        onChange={(value) => {
          setCap(value)
          const number = Number(value.replace(',', '.'))
          if (Number.isFinite(number) && number >= 0) onChange({ ...settings, dailyCapUsd: number })
        }}
      />
    </VStack>
  )
}

export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const info = useApp((s) => s.info)
  const saved = useApp((s) => s.settings)
  const [settings, setSettings] = useState<Settings | null>(saved)
  useEffect(() => setSettings((current) => (current && saved ? { ...current, workspaceRoots: saved.workspaceRoots } : saved)), [saved])
  if (!settings) return null
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} width={560} purpose="form">
      <DialogHeader title="Settings" subtitle={`Agent Hub ${info?.version ?? ''}`} onOpenChange={(o) => !o && onClose()} />
      <VStack gap={5} padding={4}>
        <VStack gap={2}>
          <Text size="sm" weight="semibold">
            Folders of projects
          </Text>
          <Text size="sm" color="secondary">
            Each folder inside these becomes a project, with the Claude Code sessions that ran in it.
          </Text>
          {settings.workspaceRoots.map((root) => (
            <HStack key={root} gap={2} align="center" className="ah-root-row">
              <code className="ah-grow ah-ellipsis">{root}</code>
              <Button
                size="sm"
                variant="ghost"
                label="Remove"
                onClick={() => setSettings({ ...settings, workspaceRoots: settings.workspaceRoots.filter((r) => r !== root) })}
              />
            </HStack>
          ))}
          <HStack>
            <Button size="sm" label="Add a folder…" onClick={() => void addWorkspaceRoot()} />
          </HStack>
        </VStack>

        <VStack gap={3}>
          <Text size="sm" weight="semibold">
            Daily reports
          </Text>
          <Switch
            label="Write a report the first time I open an active project each day"
            value={settings.reportsAuto}
            onChange={(reportsAuto) => setSettings({ ...settings, reportsAuto })}
          />
          <HStack gap={3} align="end">
            <Selector
              label="Length"
              value={settings.reportSize}
              onChange={(reportSize) => setSettings({ ...settings, reportSize: reportSize as ReportSize })}
              options={[
                { value: 'short', label: 'Short' },
                { value: 'medium', label: 'Medium' },
                { value: 'long', label: 'Long' },
              ]}
            />
            <Selector
              label="Model"
              value={settings.reportModel}
              onChange={(reportModel) => setSettings({ ...settings, reportModel })}
              options={[
                { value: 'haiku', label: 'Haiku (fastest)' },
                { value: 'sonnet', label: 'Sonnet' },
                { value: 'opus', label: 'Opus (best)' },
              ]}
            />
          </HStack>
          <TextInput
            label="Claude Code"
            description="Empty finds `claude` on your shell's PATH."
            placeholder="claude"
            value={settings.claudePath}
            onChange={(claudePath) => setSettings({ ...settings, claudePath })}
          />
        </VStack>

        <UsageSection settings={settings} onChange={setSettings} />

        <VStack gap={3}>
          <Text size="sm" weight="semibold">
            Hub
          </Text>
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
        </VStack>
        <HStack gap={2} hAlign="end">
          <Button variant="ghost" label="Cancel" onClick={onClose} />
          <Button
            variant="primary"
            label="Save"
            onClick={() => {
              void saveSettings(settings).then(async () => {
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
