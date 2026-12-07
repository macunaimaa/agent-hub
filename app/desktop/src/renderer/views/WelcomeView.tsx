import { Button } from '@astryxdesign/core/Button'
import { Heading } from '@astryxdesign/core/Heading'
import { HStack } from '@astryxdesign/core/HStack'
import { Icon } from '@astryxdesign/core/Icon'
import { Text } from '@astryxdesign/core/Text'
import { VStack } from '@astryxdesign/core/VStack'
import { useState } from 'react'
import type { HubInfo } from '@shared/ipc'
import * as I from '../components/icons'

const COMMAND = 'python3 hub/hub.py install'

function Step({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <HStack gap={3} align="start">
      <span className="ah-step-mini">{n}</span>
      <Text size="base" className="ah-grow">
        {children}
      </Text>
    </HStack>
  )
}

/** First run: the hub is missing (or the CLI is too old to speak snapshot v3). */
export function WelcomeView({ info, error }: { info: HubInfo | null; error: string | null }) {
  const [copied, setCopied] = useState(false)
  const installed = info?.installed ?? false
  return (
    <div className="ah-scroll">
      <VStack gap={5} className="ah-column ah-pt-12">
        <VStack gap={2}>
          <Heading level={1} className="ah-welcome-title">
            Welcome to Agent Hub
          </Heading>
          <Text size="lg" color="secondary">
            {installed
              ? 'The hub is installed, but its output could not be read.'
              : 'Agent Hub shows what your coding agents decided, need, measured and asked, so you can decide with one click.'}
          </Text>
        </VStack>
        {error && installed && (
          <VStack gap={1} className="ah-error-box">
            <Text size="sm" weight="bold">
              Details
            </Text>
            <Text size="sm" className="ah-mono ah-pre">
              {error}
            </Text>
          </VStack>
        )}
        <VStack gap={3}>
          <Step n={1}>
            Install the hub CLI. From the repository, run:
            <HStack gap={2} align="center" className="ah-command">
              <Text size="base" weight="medium" className="ah-mono ah-grow">
                {COMMAND}
              </Text>
              <Button
                size="sm"
                label={copied ? 'Copied' : 'Copy'}
                icon={<Icon icon={copied ? I.Check : I.Copy} size="sm" />}
                onClick={() => {
                  void navigator.clipboard.writeText(COMMAND)
                  setCopied(true)
                }}
              />
            </HStack>
          </Step>
          <Step n={2}>
            The app looks for the hub in <code className="ah-mono">{info?.hubDir ?? '~/hub'}</code>. Use <code className="ah-mono">HUB_DIR</code> or Settings to point elsewhere.
          </Step>
          <Step n={3}>Ask an agent to record a decision. It appears here as soon as it is written.</Step>
        </VStack>
      </VStack>
    </div>
  )
}
