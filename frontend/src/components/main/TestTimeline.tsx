import { colors } from '../../lib/colors'

interface TestTimelineProps {
  currentTime: number // Current elapsed time in seconds
  totalTime: number // Total test duration in seconds
}

export function TestTimeline({ currentTime, totalTime }: TestTimelineProps) {
  const progress = totalTime > 0 ? Math.min(1.0, currentTime / totalTime) : 0
  
  const formatTime = (seconds: number): string => {
    const mins = Math.floor(seconds / 60)
    const secs = Math.floor(seconds % 60)
    return `${mins}:${secs.toString().padStart(2, '0')}`
  }

  return (
    <div
      style={{
        backgroundColor: colors.white,
        border: `2px solid ${colors.border}`,
        borderRadius: '10px',
        padding: '20px',
      }}
    >
      <div
        style={{
          fontSize: '20px',
          fontWeight: 'bold',
          color: colors.text,
          marginBottom: '15px',
          fontFamily: 'Arial, sans-serif',
        }}
      >
        Leak Test Progress
      </div>
      <div style={{ position: 'relative', width: '100%', height: '50px' }}>
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '20px',
            right: '20px',
            height: '25px',
            backgroundColor: '#EEEEEE',
            border: `1px solid ${colors.border}`,
            borderRadius: '4px',
            transform: 'translateY(-50%)',
          }}
        />
        {progress > 0 && (
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: '20px',
              width: `calc(${progress * 100}% - 40px)`,
              height: '25px',
              backgroundColor: colors.primary,
              borderRadius: '4px',
              transform: 'translateY(-50%)',
              transition: 'width 0.3s ease',
            }}
          />
        )}
        <div
          style={{
            position: 'absolute',
            top: '50%',
            left: '20px',
            transform: 'translateY(calc(-50% + 20px))',
            fontSize: '18px',
            color: colors.textSecondary,
            fontFamily: 'Arial, sans-serif',
          }}
        >
          0:00
        </div>
        <div
          style={{
            position: 'absolute',
            top: '50%',
            right: '20px',
            transform: 'translateY(calc(-50% + 20px))',
            fontSize: '18px',
            color: colors.textSecondary,
            fontFamily: 'Arial, sans-serif',
          }}
        >
          {formatTime(totalTime)}
        </div>
      </div>
    </div>
  )
}

