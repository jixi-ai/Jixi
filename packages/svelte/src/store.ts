import { writable } from 'svelte/store'
import { JixiClient, type JixiClientConfig } from '@jixi/js'

export function createJixiStore(config?: JixiClientConfig) {
  const client = new JixiClient(config)
  const { subscribe, set } = writable(client)
  return { subscribe, set, client }
}
