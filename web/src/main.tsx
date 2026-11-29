import { createRoot } from 'react-dom/client'
import '@fontsource/poppins/latin-300.css'
import '@fontsource/poppins/latin-400.css'
import '@fontsource/poppins/latin-500.css'
import '@fontsource/poppins/latin-600.css'
import '@fontsource/poppins/latin-700.css'
import tokens from './theme/tokens.json'
import './styles.css'
import { App } from './App'

for (const [name, value] of Object.entries(tokens)) {
  document.documentElement.style.setProperty('--' + name, value)
}
createRoot(document.getElementById('root')!).render(<App />)

