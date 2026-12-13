import './Firebase/config'
import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import { QueryClientProvider } from '@tanstack/react-query'
import App from './App.tsx'
import { createSessionClient, sessionScope } from './modules/auth/sessionScope'
import { AuthProvider, useAuth } from './modules/auth/context/AuthContext'
import { AppThemeProvider } from './shared/contexts/ThemeProvider'
import { LanguageProvider } from './shared/contexts/LanguageProvider'
import { NotificationProvider } from './shared/providers/NotificationProvider'
import { PwaPrompts } from './shared/pwa/PwaPrompts'
import IdleSessionTimeout from './modules/auth/components/IdleSessionTimeout'
import MustChangePasswordGate from './modules/auth/components/MustChangePasswordGate'
import ErrorBoundary from './shared/components/ErrorBoundary'
import ConfigRequiredScreen from './components/ConfigRequiredScreen'
import { firebaseConfigStatus } from './Firebase/config'
import { installChunkReloadGuard } from './shared/pwa/chunkReload'
import './index.css'

// Item 2.2: hashed build files are served `immutable`, so a browser holding an
// old index.html (deep links keep Firebase's default caching) can request a
// chunk the last deploy deleted. Reload once, then surface it.
installChunkReloadGuard(window, window.sessionStorage)

// Key the whole private tree, not only the queries: notification state,
// selections and pending mutations must not survive a change of principal.
function Session() {
  const { user } = useAuth()
  return <SessionProviders key={sessionScope(user)} />
}

function SessionProviders() {
  const [client] = React.useState(createSessionClient)
  React.useEffect(() => () => {
    // clear destroys pending query retries and evicts mutation results. Late
    // callbacks can only ever refer to this detached client.
    client.clear()
  }, [client])
  return (
    <QueryClientProvider client={client}>
      <AppThemeProvider>
        <LanguageProvider>
          <MustChangePasswordGate>
            <NotificationProvider>
              <App />
              <PwaPrompts />
              <IdleSessionTimeout />
            </NotificationProvider>
          </MustChangePasswordGate>
        </LanguageProvider>
      </AppThemeProvider>
    </QueryClientProvider>
  )
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <ErrorBoundary>
      {firebaseConfigStatus.configured || !import.meta.env.PROD ? (
        <BrowserRouter>                          {/* ← ONLY Router in entire app */}
          <AuthProvider>
            <Session />
          </AuthProvider>
        </BrowserRouter>
      ) : (
        // Firebase web config was not embedded at build time — show an explicit,
        // actionable screen instead of a cryptically broken app.
        <ConfigRequiredScreen status={firebaseConfigStatus} />
      )}
    </ErrorBoundary>
  </React.StrictMode>,
)