import { createRoot } from 'react-dom/client'
import { App } from './App'
import './index.css'

// Dropping a file outside the Local panel must never navigate the host window.
for (const type of ['dragover', 'drop']) window.addEventListener(type, (e) => e.preventDefault())

createRoot(document.getElementById('root')!).render(<App />)
