import { Badge } from '@astryxdesign/core/Badge'
import { Button } from '@astryxdesign/core/Button'
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { IconButton } from '@astryxdesign/core/IconButton'
import { Text } from '@astryxdesign/core/Text'
import { TextArea } from '@astryxdesign/core/TextArea'
import { VStack } from '@astryxdesign/core/VStack'
import { useState } from 'react'
import type { AnnotationTarget, Project, Thread, ThreadMessage } from '@shared/model'
import type { CommentType } from '@shared/ipc'
import { authorLabel, formatTime, isAgent, relative } from '../domain/format'
import { COMMENT_LABEL, THREAD_STATE_LABEL, isUnread, threadStamp } from '../domain/threads'
import { annotate, archive, markThreadRead, promote, reply, useApp } from '../state/store'
import * as I from './icons'

const COMMENT_ICON = {
  comment: I.MessageCircle,
  later: I.Bookmark,
  ask_agent: I.Send,
  understood: I.Lightbulb,
  unclear: I.CircleHelp,
} as const

function Avatar({ author, size = 26 }: { author: string; size?: number }) {
  const agent = isAgent(author)
  return (
    <span className="ah-avatar" data-agent={agent || undefined} style={{ width: size, height: size }}>
      {agent ? <I.Sparkles size={size * 0.5} strokeWidth={2.4} /> : authorLabel(author).charAt(0).toUpperCase()}
    </span>
  )
}

function Message({ message, children }: { message: Pick<ThreadMessage, 'author' | 't' | 'text'>; children?: React.ReactNode }) {
  return (
    <HStack gap={2} align="start">
      <Avatar author={message.author} />
      <VStack gap={0.5} className="ah-grow">
        <HStack gap={1.5} align="center" wrap="wrap">
          <Text size="sm" weight="semibold">
            {authorLabel(message.author)}
          </Text>
          <span title={formatTime(message.t)}>
            <Text size="xsm" color="secondary">
              {relative(message.t)}
            </Text>
          </span>
          {children}
        </HStack>
        <Text size="base" className="ah-pre">
          {message.text}
        </Text>
      </VStack>
    </HStack>
  )
}

function ThreadCard({ project, thread }: { project: Project; thread: Thread }) {
  const readMarks = useApp((s) => s.readMarks)
  const [replying, setReplying] = useState(false)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const unread = isUnread(thread, readMarks)
  const send = async () => {
    if (!draft.trim()) return
    setSending(true)
    const ok = await reply(project.name, thread.id, draft.trim())
    setSending(false)
    if (ok) {
      setDraft('')
      setReplying(false)
    }
  }
  return (
    <VStack
      gap={2}
      className="ah-thread"
      data-archived={thread.state === 'archived' || undefined}
      onClick={() => unread && markThreadRead(thread.id, threadStamp(thread))}
    >
      {thread.target.type === 'viz' && thread.target.exact && (
        <Text size="sm" color="secondary" className="ah-quote">
          {thread.target.exact}
        </Text>
      )}
      <Message message={thread}>
        {thread.type !== 'comment' && thread.type in COMMENT_LABEL && (
          <Badge variant="neutral" label={COMMENT_LABEL[thread.type as CommentType]} />
        )}
        {thread.state !== 'note' && (
          <Badge variant={thread.state === 'queued' ? 'orange' : thread.state === 'answered' ? 'green' : 'neutral'} label={THREAD_STATE_LABEL[thread.state]} />
        )}
        {unread && <Badge variant="red" label="New reply" />}
      </Message>
      {thread.replies.map((r) => (
        <VStack key={r.id} className="ah-reply">
          <Message message={r} />
        </VStack>
      ))}
      {replying ? (
        <VStack gap={1.5} className="ah-reply">
          <TextArea label="Reply" isLabelHidden value={draft} onChange={setDraft} placeholder="Reply" />
          <HStack gap={1.5} hAlign="end">
            <Button variant="ghost" size="sm" label="Cancel" onClick={() => (setReplying(false), setDraft(''))} />
            <Button variant="primary" size="sm" label="Send" isLoading={sending} isDisabled={!draft.trim()} onClick={() => void send()} />
          </HStack>
        </VStack>
      ) : (
        thread.state !== 'archived' && (
          <HStack gap={0.5} className="ah-thread-actions">
            <IconButton variant="ghost" size="sm" label="Reply" tooltip="Reply" icon={<Icon icon={I.CornerUpLeft} size="sm" />} onClick={() => setReplying(true)} />
            {thread.state === 'later' && (
              <IconButton
                variant="ghost"
                size="sm"
                label="Send to the agent"
                tooltip="Send to the agent: joins the project's next conversation"
                icon={<Icon icon={I.Send} size="sm" />}
                onClick={() => void promote(project.name, thread.id)}
              />
            )}
            <IconButton variant="ghost" size="sm" label="Archive" tooltip="Archive" icon={<Icon icon={I.Archive} size="sm" />} onClick={() => void archive(project.name, thread.id)} />
          </HStack>
        )
      )}
    </VStack>
  )
}

/** Comments of one item (or of the project when `threads` are the project's). Oldest first. */
export function ThreadList({ project, threads, emptyText }: { project: Project; threads: Thread[]; emptyText: string }) {
  const [showArchived, setShowArchived] = useState(false)
  const sorted = [...threads].sort((a, b) => a.t.localeCompare(b.t))
  const archived = sorted.filter((t) => t.state === 'archived').length
  const visible = showArchived ? sorted : sorted.filter((t) => t.state !== 'archived')
  return (
    <VStack gap={1}>
      <HStack gap={1.5} align="center">
        <Text size="sm" weight="bold" className="ah-grow">
          Comments {visible.length > 0 && <Text size="xsm" color="secondary">{visible.length}</Text>}
        </Text>
        {archived > 0 && <Button variant="ghost" size="sm" label={showArchived ? 'Hide archived' : `Archived (${archived})`} onClick={() => setShowArchived((v) => !v)} />}
      </HStack>
      {visible.length === 0 && (
        <Text size="sm" color="secondary">
          {emptyText}
        </Text>
      )}
      {visible.map((t) => (
        <ThreadCard key={t.id} project={project} thread={t} />
      ))}
    </VStack>
  )
}

/** Fixed composer at the bottom of the inspector. */
export function Composer({ project, target, placeholder }: { project: string; target: AnnotationTarget; placeholder: string }) {
  const [text, setText] = useState('')
  const [type, setType] = useState<CommentType>('comment')
  const [sending, setSending] = useState(false)
  // One line until the owner starts a comment, so the record above keeps the room.
  const [active, setActive] = useState(false)
  const open = active || text.length > 0
  const send = async () => {
    if (!text.trim()) return
    setSending(true)
    const ok = await annotate({ project, type, text: text.trim(), target })
    setSending(false)
    if (ok) setText('')
  }
  const TypeIcon = COMMENT_ICON[type]
  return (
    <VStack gap={1.5} className="ah-composer">
      <TextArea
        label="Write a comment"
        isLabelHidden
        value={text}
        onChange={setText}
        placeholder={placeholder}
        rows={open ? 3 : 1}
        onFocus={() => setActive(true)}
        onBlur={() => setActive(false)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) void send()
        }}
      />
      {open && (
      <HStack gap={1.5} align="center">
        <DropdownMenu
          button={{ label: COMMENT_LABEL[type], variant: 'ghost', size: 'sm', icon: <Icon icon={TypeIcon} size="sm" /> }}
          items={(Object.keys(COMMENT_LABEL) as CommentType[]).map((key) => ({
            label: COMMENT_LABEL[key],
            icon: <Icon icon={COMMENT_ICON[key]} size="sm" />,
            onClick: () => setType(key),
          }))}
        />
        <span className="ah-grow" />
        <Button variant="primary" size="sm" label="Send" icon={<Icon icon={I.Send} size="sm" />} isLoading={sending} isDisabled={!text.trim()} onClick={() => void send()} />
      </HStack>
      )}
    </VStack>
  )
}
