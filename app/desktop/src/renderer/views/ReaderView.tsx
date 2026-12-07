import { Button } from '@astryxdesign/core/Button'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { pageUrl } from '@shared/ipc'
import type { Item, Project } from '@shared/model'
import { decisionExplainedBy } from '../domain/records'
import { back, replaceRoute, useApp } from '../state/store'
import * as I from '../components/icons'
import { GlobalId } from '../components/Primitives'

/** An HTML page from the hub, read in a sandboxed frame served by the app (read-only, no access to the app). */
export function ReaderView({ project, page, inspector }: { project: Project; page: Item; inspector: boolean }) {
  const history = useApp((s) => s.history)
  const link = decisionExplainedBy(project, page)
  const file = page.path || `${project.path}/${page.file}`
  return (
    <VStack gap={0} className="ah-fill ah-reader">
      <HStack gap={2} align="center" className="ah-reader-bar">
        <Button variant="ghost" size="sm" label={history.length > 0 ? 'Back' : 'Back to timeline'} icon={<Icon icon={I.ArrowLeft} size="sm" />} onClick={back} />
        <VStack gap={0} className="ah-grow ah-min0">
          <Text size="base" weight="semibold" maxLines={1}>
            {page.title || page.file}
          </Text>
          <HStack gap={2} align="center">
            <Text size="xsm" color="secondary" className="ah-mono">
              {page.file}
            </Text>
            {link && <GlobalId gid={link.decision.gid} kind="decision" size="xsm" />}
          </HStack>
        </VStack>
        <Button variant="ghost" size="sm" label="Open with system app" icon={<Icon icon={I.ArrowUpRight} size="sm" />} onClick={() => void window.hub.openPath(file)} />
        <Button
          variant={inspector ? 'primary' : 'secondary'}
          size="sm"
          label={inspector ? 'Hide comments' : 'Comments'}
          icon={<Icon icon={I.MessageCircle} size="sm" />}
          onClick={() => replaceRoute({ name: 'page', project: project.name, pageId: page.id, inspector: !inspector })}
        />
      </HStack>
      <iframe
        key={file}
        title={page.title || page.file}
        className="ah-reader-frame"
        src={pageUrl(file)}
        sandbox="allow-scripts allow-same-origin allow-popups allow-forms"
        referrerPolicy="no-referrer"
      />
    </VStack>
  )
}
