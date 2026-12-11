import { httpRequest } from '../util/Http'
import type { HttpRequestConfig } from '../util/Http'
import PQueue from 'p-queue'
import type { WebhookNtfyConfig } from '../interface/Config'
import { flushQueue } from './Queue'

export interface NtfySendOptions {
    title?: string
    priority?: 1 | 2 | 3 | 4 | 5
    tags?: string[]
    markdown?: boolean
}

const ntfyQueue = new PQueue({
    interval: 1000,
    intervalCap: 2,
    carryoverConcurrencyCount: true
})

function resolveNtfyEndpoint(rawUrl: string, configuredTopic?: string): { endpoint: string; topic: string } | null {
    const trimmedUrl = rawUrl.trim().replace(/\/+$/, '')
    const trimmedTopic = configuredTopic?.trim().replace(/^\/+|\/+$/g, '')

    if (trimmedTopic) {
        return { endpoint: trimmedUrl, topic: trimmedTopic }
    }

    try {
        const parsed = new URL(trimmedUrl)
        const segments = parsed.pathname.split('/').filter(Boolean)
        const topic = segments.pop()
        if (!topic) return null
        parsed.pathname = segments.length ? `/${segments.join('/')}` : '/'
        return { endpoint: parsed.toString().replace(/\/+$/, ''), topic }
    } catch {
        return null
    }
}

export async function sendNtfy(
    config: WebhookNtfyConfig,
    content: string,
    options: NtfySendOptions = {}
): Promise<void> {
    if (!config?.url) return

    const target = resolveNtfyEndpoint(config.url, config.topic)
    if (!target) {
        console.error('[Ntfy] 缺少有效的 topic 配置，跳过推送')
        return
    }

    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (config.token) headers['Authorization'] = `Bearer ${config.token}`

    const payload: Record<string, unknown> = {
        topic: target.topic,
        message: content,
        priority: options.priority ?? config.priority ?? 3
    }

    const title = options.title ?? config.title
    if (title) payload.title = title

    const tags = options.tags ?? config.tags
    if (tags?.length) payload.tags = tags

    if (options.markdown) payload.markdown = true

    const request: HttpRequestConfig = {
        method: 'POST',
        url: target.endpoint,
        headers,
        data: payload,
        timeout: 10000
    }

    await ntfyQueue.add(async () => {
        try {
            await httpRequest(request)
        } catch (err) {
            const status = (err as { response?: { status?: number } })?.response?.status
            if (status === 429) return
            console.error('[Ntfy] 推送失败:', err instanceof Error ? err.message : String(err))
        }
    })
}

export function flushNtfyQueue(timeoutMs = 5000): Promise<void> {
    return flushQueue(ntfyQueue, timeoutMs)
}
