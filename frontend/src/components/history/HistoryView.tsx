import HistorySection from '../settings/sections/HistorySection'
import { colors } from '../../lib/colors'

export default function HistoryView() {
  return (
    <div style={{ 
      height: 'calc(100vh - 160px)', 
      backgroundColor: colors.background, 
      padding: '20px', 
      overflow: 'hidden', 
      display: 'flex', 
      flexDirection: 'column',
      touchAction: 'pan-x pan-y'
    }}>
      <HistorySection />
    </div>
  )
}

