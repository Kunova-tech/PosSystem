import { ModalBackdropGuard } from '@/components/ui/ModalBackdropGuard'
import { AppRouter } from '@/routes/router'
import { ToastHost } from '@/components/ui/Toast'

export function App() {
  return (
    <>
      <AppRouter />
      <ToastHost />
      <ModalBackdropGuard />
    </>
  )
}
