import { colors } from '../../lib/colors'
import { useScrollable } from '../../hooks/useScrollable'

export default function DiagnosticsView() {
  // Setup scrollable container with gesture support
  const diagnosticsScrollRef = useScrollable({
    direction: 'vertical',
    gestures: {
      swipeThreshold: 50,
      swipeTimeout: 300,
      enableVerticalSwipe: true,
      enableHorizontalSwipe: false,
    }
  })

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
      <div style={{ flexShrink: 0, marginBottom: '20px' }}>
        <h2 style={{
          fontSize: '35px',
          fontWeight: 'bold',
          color: colors.text,
          fontFamily: 'Arial, sans-serif',
        }}>
          Diagnostics
        </h2>
      </div>
      <div 
        ref={diagnosticsScrollRef}
        className="scrollable-vertical" 
        style={{ flex: 1, overflowY: 'auto', overflowX: 'hidden', touchAction: 'pan-y', WebkitOverflowScrolling: 'touch' as any }}
      >
        <div style={{
          backgroundColor: colors.white,
          borderRadius: '8px',
          padding: '20px',
          border: `1px solid ${colors.border}`,
        }}>
          <p style={{ color: colors.text }}>Diagnostics view - To be implemented</p>
        </div>
      </div>
    </div>
  )
}

