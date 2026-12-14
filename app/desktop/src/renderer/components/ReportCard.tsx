import { Button } from '@astryxdesign/core/Button'
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl'
import { Spinner } from '@astryxdesign/core/Spinner'
import { Switch } from '@astryxdesign/core/Switch'
import { useEffect, useState } from 'react'
import type { ReportSize } from '@shared/workspace'
import { dayHeader, formatTime, todayKey } from '../domain/format'
import { generateReport, loadReport, openFolder, saveSettings, useApp } from '../state/store'
import { linkCitations, SOURCE_SCHEME } from '../domain/citations'
import { money, tokens } from '../domain/usage'
import { Prose } from './Prose'

const SIZES: { value: ReportSize; label: string }[] = [
  { value: 'short', label: 'Short' },
  { value: 'medium', label: 'Medium' },
  { value: 'long', label: 'Long' },
]

/** The project's state in a few paragraphs, written by Claude from its sessions, commits and hub notes. */
export function ReportCard({ project, hasSessions }: { project: string; hasSessions: boolean }) {
  const state = useApp((s) => s.reports.get(project))
  const settings = useApp((s) => s.settings)
  const [size, setSize] = useState<ReportSize>(settings?.reportSize ?? 'medium')
  useEffect(() => void loadReport(project), [project])
  const report = state?.report ?? null
  const running = state?.kind === 'running'
  const today = todayKey()
  return (
    <section className="ah-report" aria-label="Project report">
      <header className="ah-report-head">
        <div className="ah-grow">
          <h2 className="ah-report-title">Project update</h2>
          <p className="ah-report-sub">
            {running
              ? `Claude is writing a ${state.size} report…`
              : report
                ? [
                    `${report.day === today ? 'Today' : dayHeader(report.day, today)} at ${formatTime(report.generated)}`,

                  ]
                    .filter(Boolean)
                    .join(' · ')
                : hasSessions
                  ? 'No report yet.'
                  : 'No Claude sessions in this folder yet.'}
          </p>
        </div>
        {settings && (
          <Switch
            label="Daily reports, all projects"
            labelTooltip="Writes a report the first time you open an active project each day, in every project; Settings has the same switch"
            size="sm"
            value={settings.reportsAuto}
            onChange={(reportsAuto) => void saveSettings({ ...settings, reportsAuto })}
          />
        )}
      </header>
      {running && !report && (
        <div className="ah-report-wait">
          <Spinner size="sm" label="Writing the report" />
        </div>
      )}
      {report && (
        <div className="ah-report-body" data-stale={running || undefined}>
          <Prose
            text={linkCitations(report.text, report.sources)}
            size="base"
            onLink={(href) => {
              if (!href.startsWith(SOURCE_SCHEME)) return false
              const source = report.sources?.[decodeURIComponent(href.slice(SOURCE_SCHEME.length))]
              if (source?.kind === 'prompt') openFolder(project, source.file, source.turn)
              return true
            }}
          />
        </div>
      )}
      {state?.kind === 'error' && <p className="ah-report-error">The report failed: {state.message}</p>}
      {report && <p className="ah-report-sub">{report.size} · {report.model}
        {report.usage && ` · ${tokens(report.usage.inputTokens + report.usage.outputTokens)} tokens · ${money(report.usage.costUsd)}`}
      </p>}
      <footer className="ah-report-foot">
        <SegmentedControl label="Report length" size="sm" value={size} onChange={(v) => setSize(v as ReportSize)}>
          {SIZES.map((s) => (
            <SegmentedControlItem key={s.value} value={s.value} label={s.label} />
          ))}
        </SegmentedControl>
        <span className="ah-grow" />
        <Button size="sm" label={report ? 'Write a new report' : 'Write report'} isLoading={running} isDisabled={!hasSessions} onClick={() => generateReport(project, size)} />
      </footer>
    </section>
  )
}
