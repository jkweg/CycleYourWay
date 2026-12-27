import { Component, type ErrorInfo, type ReactNode } from 'react'
import { isChunkLoadError, reloadForNewVersion } from '../lib/chunkReload'
import { captureException } from '../lib/monitoring'
import { Button } from './ui/controls'
import { HeaderArt } from './ui/ornaments'

type ErrorBoundaryProps = {
  children: ReactNode
  where: string
  title?: string
  description?: string
  actionLabel?: string
  onAction?: () => void
}

type ErrorBoundaryState = { error: Error | null }

class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    if (isChunkLoadError(error) && reloadForNewVersion()) return
    captureException(error, { where: this.props.where, componentStack: info.componentStack })
  }

  handleAction = () => {
    if (this.props.onAction) {
      this.setState({ error: null })
      this.props.onAction()
    } else {
      window.location.reload()
    }
  }

  render() {
    if (!this.state.error) return this.props.children
    const isMissingChunk = isChunkLoadError(this.state.error)
    const {
      title = isMissingChunk ? 'Nie udało się wczytać tej części' : 'Coś poszło nie tak',
      description = isMissingChunk
        ? 'Sprawdź internet i odśwież aplikację. Twoje zapisane trasy i jazdy są bezpieczne.'
        : 'Aplikacja napotkała nieoczekiwany błąd. Twoje zapisane trasy i jazdy są bezpieczne.',
      actionLabel = 'Odśwież aplikację',
    } = this.props
    return (
      <div
        role="alert"
        className="fixed inset-0 z-[5000] flex overflow-y-auto bg-vanilla-deep p-4"
      >
        <div className="m-auto w-full max-w-[420px] overflow-hidden rounded-[28px] bg-vanilla shadow-[0_30px_80px_rgba(40,54,24,0.25)]">
          <div className="relative h-32 bg-[#f3cf98]">
            <HeaderArt sticker="mapa" stickerClassName="inset-x-0 bottom-3 mx-auto h-[84px] w-[84px] rotate-6" />
          </div>
          <div className="px-6 pb-6 pt-3 text-center">
            <h1 className="font-display text-[27px] leading-[1.3] text-wine">{title}</h1>
            <p className="mt-2 text-[15px] leading-relaxed text-ink">{description}</p>
            <Button className="mt-5 w-full" onClick={this.handleAction}>
              {actionLabel}
            </Button>
          </div>
        </div>
      </div>
    )
  }
}

export default ErrorBoundary
