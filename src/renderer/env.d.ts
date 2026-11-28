import type * as React from 'react'

declare global {
  interface Window {
    musicMic: { e2e: boolean; onHotkey: (cb: (name: string) => void) => () => void }
  }
  namespace JSX {
    interface IntrinsicElements {
      webview: React.DetailedHTMLProps<React.HTMLAttributes<HTMLElement>, HTMLElement> & {
        src?: string
        partition?: string
      }
    }
  }
}

export {}
