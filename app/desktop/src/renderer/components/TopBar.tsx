import { Button } from '@astryxdesign/core/Button'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Text } from '@astryxdesign/core/Text'
import { TextInput } from '@astryxdesign/core/TextInput'
import type { RefObject } from 'react'
import { back, toggleTodayOnly, useApp } from '../state/store'
import * as I from './icons'

export type SearchScope = 'project' | 'all'

export function TopBar({
  query,
  onQuery,
  scope,
  onScope,
  searching,
  onClose,
  onKeyDown,
  inputRef,
  canScopeProject,
  showTodayToggle,
  backLabel,
}: {
  query: string
  onQuery: (value: string) => void
  scope: SearchScope
  onScope: (scope: SearchScope) => void
  searching: boolean
  onClose: () => void
  onKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void
  inputRef: RefObject<HTMLInputElement | null>
  canScopeProject: boolean
  /** The hub's Today filter; hidden on screens it does not change. */
  showTodayToggle: boolean
  backLabel: string | null
}) {
  const hasHistory = useApp((s) => s.history.length > 0)
  const todayOnly = useApp((s) => s.todayOnly)
  const mac = navigator.platform.includes('Mac')
  return (
    <HStack gap={2} align="center" className="ah-topbar">
      {hasHistory && backLabel && !searching && (
        <Button variant="ghost" size="sm" label={backLabel} icon={<Icon icon={I.ArrowLeft} size="sm" />} onClick={back} />
      )}
      <div className="ah-search-input ah-grow">
        <TextInput
          ref={inputRef}
          label="Search"
          isLabelHidden
          placeholder="Search prompts, answers and records"
          startIcon="search"
          value={query}
          onChange={onQuery}
          onKeyDown={onKeyDown}
          size="md"
        />
      </div>
      {showTodayToggle && <button
        type="button"
        className="ah-today-toggle"
        aria-pressed={todayOnly}
        title={todayOnly ? 'Showing only today. Click to see everything (T)' : 'Show only what was decided and done today (T)'}
        onClick={toggleTodayOnly}
      >
        <I.Calendar size={14} />
        Today
      </button>}
      <DropdownMenu
        button={{ label: scope === 'project' ? 'This project' : 'All projects', variant: 'ghost', size: 'sm' }}
        placement="below"
        alignment="end"
        items={[
          { label: 'This project', isDisabled: !canScopeProject, onClick: () => onScope('project') },
          { label: 'All projects', onClick: () => onScope('all') },
        ]}
      />
      {searching ? (
        <IconButton variant="ghost" size="sm" label="Close search" tooltip="Close search" icon={<Icon icon={I.XCircle} size="sm" />} onClick={onClose} />
      ) : (
        <Text size="xsm" color="secondary" className="ah-shortcut">
          {mac ? '⌘K' : 'Ctrl K'}
        </Text>
      )}
    </HStack>
  )
}
