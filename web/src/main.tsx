import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { JoinPage } from './components/JoinPage'
import { PublicPage } from './components/PublicPage'
import { Lightbox } from './components/Lightbox'
import './fontfaces'
import { applyFonts } from './fonts'
import { renderLook } from './themes'
import { startDepth } from './lib/depth'
import './styles.css'

applyFonts()
renderLook()
startDepth()

const shared = /^\/s\/([\w-]+)\/?$/.exec(location.pathname)
const invited = /^\/join\/([\w-]+)\/?$/.exec(location.pathname)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {shared ? <><PublicPage token={shared[1]} /><Lightbox /></> : invited ? <JoinPage token={invited[1]} /> : <App />}
  </StrictMode>,
)
