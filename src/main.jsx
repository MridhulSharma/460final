import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import Simulator3D from './components/Simulator3D.jsx'
import './index.css'

createRoot(document.getElementById('root')).render(
  <StrictMode><Simulator3D /></StrictMode>,
)
