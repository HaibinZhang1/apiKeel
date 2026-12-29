import { createApp, h, Component } from 'vue'
import ClConfirmComponent from './ClConfirm.vue'
import type { ConfirmType } from '@src/types/components/components'

export type ClConfirmOptions = {
  content: string
  title?: string
  type?: ConfirmType
  confirmButtonText?: string
  cancelButtonText?: string
  showCheckbox?: boolean
  checkboxText?: string
  distinguishCancelAndClose?: boolean
  zIndex?: number
}

const resolveTopZIndex = (): number => {
  let maxZ = 9999
  if (typeof document !== 'undefined') {
    const overlays = document.querySelectorAll<HTMLElement>('.el-overlay, .cl-confirm-wrapper')
    overlays.forEach((el) => {
      const parsed = Number.parseInt(window.getComputedStyle(el).zIndex || '0', 10)
      if (Number.isFinite(parsed) && parsed >= maxZ) {
        maxZ = parsed + 10
      }
    })
  }
  return maxZ
}

type ResolveValue = { value: 'confirm' | 'cancel' | 'close'; checked: boolean }

export const ClConfirm = (options: ClConfirmOptions): Promise<ResolveValue> => {
  return new Promise((resolve, reject) => {
    const container = document.createElement('div')
    document.body.appendChild(container)

    let visible = true
    let app: ReturnType<typeof createApp> | null = null

    const destroy = () => {
      if (app) {
        app.unmount()
        app = null
      }
      if (container.parentNode) {
        container.parentNode.removeChild(container)
      }
    }

    const handleConfirm = (checked: boolean) => {
      visible = false
      destroy()
      resolve({ value: 'confirm', checked })
    }

    const handleCancel = () => {
      visible = false
      destroy()
      reject('cancel')
    }

    const handleClose = () => {
      visible = false
      destroy()
      if (options.distinguishCancelAndClose) {
        reject('close')
      } else {
        reject('cancel')
      }
    }

    const resolvedZIndex = options.zIndex ?? resolveTopZIndex()

    app = createApp({
      setup() {
        return () => h(ClConfirmComponent as Component, {
          visible: visible,
          title: options.title,
          content: options.content,
          type: options.type || 'info',
          confirmButtonText: options.confirmButtonText,
          cancelButtonText: options.cancelButtonText,
          showCheckbox: options.showCheckbox,
          checkboxText: options.checkboxText,
          zIndex: resolvedZIndex,
          onConfirm: handleConfirm,
          onCancel: handleCancel,
          'onUpdate:visible': (val: boolean) => {
            if (!val) {
              handleClose()
            }
          }
        })
      }
    })

    app.mount(container)
  })
}
