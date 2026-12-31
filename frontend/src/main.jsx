// ilk import: eski "odakhane" anahtarlarını uygulama onları okumadan önce taşır
import './site/migrateStorage.js'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'
import { captureSignupSource } from './site/signupSource.js'

// site adresi düzeltmeden (etiketler silinmeden) önce
captureSignupSource()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
