import { useState } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { colors } from '../../lib/colors'

interface CalendarPickerProps {
  value: string // YYYY-MM-DD format
  onChange: (date: string) => void
  onClose: () => void
  minDate?: string
  maxDate?: string
  title?: string
}

export function CalendarPicker({ 
  value, 
  onChange, 
  onClose, 
  minDate, 
  maxDate,
  title = 'Select Date'
}: CalendarPickerProps) {
  const today = new Date()
  today.setHours(0, 0, 0, 0)
  
  const selectedDate = value ? new Date(value) : null
  const [currentMonth, setCurrentMonth] = useState(selectedDate || today)

  const year = currentMonth.getFullYear()
  const month = currentMonth.getMonth()

  // Get first day of month and number of days
  const firstDay = new Date(year, month, 1)
  const lastDay = new Date(year, month + 1, 0)
  const daysInMonth = lastDay.getDate()
  const startingDayOfWeek = firstDay.getDay() // 0 = Sunday, 1 = Monday, etc.

  // Adjust for Monday as first day (0 = Monday, 6 = Sunday)
  const adjustedStartingDay = startingDayOfWeek === 0 ? 6 : startingDayOfWeek - 1

  // Get previous month's days to fill the grid
  const prevMonth = new Date(year, month - 1, 0)
  const daysInPrevMonth = prevMonth.getDate()

  const dayNames = ['M', 'T', 'W', 'T', 'F', 'S', 'S']

  const goToPreviousMonth = () => {
    setCurrentMonth(new Date(year, month - 1, 1))
  }

  const goToNextMonth = () => {
    setCurrentMonth(new Date(year, month + 1, 1))
  }

  const goToToday = () => {
    setCurrentMonth(today)
  }

  const isDateDisabled = (date: Date): boolean => {
    if (minDate) {
      const min = new Date(minDate)
      min.setHours(0, 0, 0, 0)
      if (date < min) return true
    }
    if (maxDate) {
      const max = new Date(maxDate)
      max.setHours(23, 59, 59, 999)
      if (date > max) return true
    }
    return false
  }

  const isToday = (date: Date): boolean => {
    return date.toDateString() === today.toDateString()
  }

  const isSelected = (date: Date): boolean => {
    if (!selectedDate) return false
    return date.toDateString() === selectedDate.toDateString()
  }

  const handleDateClick = (date: Date) => {
    if (isDateDisabled(date)) return
    onChange(date.toISOString().split('T')[0])
    onClose()
  }

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ]

  // Generate calendar days
  const calendarDays: Array<{ date: Date; isCurrentMonth: boolean }> = []

  // Previous month days
  for (let i = adjustedStartingDay - 1; i >= 0; i--) {
    const date = new Date(year, month - 1, daysInPrevMonth - i)
    calendarDays.push({ date, isCurrentMonth: false })
  }

  // Current month days
  for (let day = 1; day <= daysInMonth; day++) {
    const date = new Date(year, month, day)
    calendarDays.push({ date, isCurrentMonth: true })
  }

  // Next month days to fill remaining cells (42 total cells for 6 weeks)
  const remainingCells = 42 - calendarDays.length
  for (let day = 1; day <= remainingCells; day++) {
    const date = new Date(year, month + 1, day)
    calendarDays.push({ date, isCurrentMonth: false })
  }

  return (
    <div
      style={{
        backgroundColor: colors.white,
        borderRadius: '12px',
        padding: '20px',
        minWidth: '320px',
        boxShadow: '0 4px 20px rgba(0, 0, 0, 0.15)',
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Header */}
      <div style={{ 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'space-between',
        marginBottom: '20px'
      }}>
        <h3 style={{ 
          fontSize: '18px', 
          fontWeight: 'bold', 
          color: colors.text,
          margin: 0
        }}>
          {title}
        </h3>
        <button
          onClick={onClose}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '4px',
            display: 'flex',
            alignItems: 'center',
            borderRadius: '4px',
            transition: 'background 0.2s',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = colors.grey
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
          }}
        >
          <X size={20} color={colors.textSecondary} />
        </button>
      </div>

      {/* Month/Year Navigation */}
      <div style={{ 
        display: 'flex', 
        alignItems: 'center', 
        justifyContent: 'space-between',
        marginBottom: '20px'
      }}>
        <button
          onClick={goToPreviousMonth}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '8px',
            display: 'flex',
            alignItems: 'center',
            borderRadius: '6px',
            transition: 'background 0.2s',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = colors.grey
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
          }}
        >
          <ChevronLeft size={20} color={colors.text} />
        </button>
        
        <div style={{ 
          fontSize: '16px', 
          fontWeight: '600', 
          color: colors.text,
          minWidth: '180px',
          textAlign: 'center'
        }}>
          {monthNames[month]} {year}
        </div>
        
        <button
          onClick={goToNextMonth}
          style={{
            background: 'none',
            border: 'none',
            cursor: 'pointer',
            padding: '8px',
            display: 'flex',
            alignItems: 'center',
            borderRadius: '6px',
            transition: 'background 0.2s',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = colors.grey
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
          }}
        >
          <ChevronRight size={20} color={colors.text} />
        </button>
      </div>

      {/* Day Names */}
      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: 'repeat(7, 1fr)', 
        gap: '4px',
        marginBottom: '8px'
      }}>
        {dayNames.map((day, index) => (
          <div
            key={index}
            style={{
              textAlign: 'center',
              fontSize: '13px',
              fontWeight: '600',
              color: colors.textSecondary,
              padding: '8px 4px',
            }}
          >
            {day}
          </div>
        ))}
      </div>

      {/* Calendar Grid */}
      <div style={{ 
        display: 'grid', 
        gridTemplateColumns: 'repeat(7, 1fr)', 
        gap: '4px'
      }}>
        {calendarDays.map(({ date, isCurrentMonth }, index) => {
          const disabled = isDateDisabled(date)
          const isTodayDate = isToday(date)
          const isSelectedDate = isSelected(date)

          return (
            <button
              key={index}
              onClick={() => handleDateClick(date)}
              disabled={disabled}
              style={{
                aspectRatio: '1',
                padding: '8px',
                border: 'none',
                borderRadius: '8px',
                fontSize: '14px',
                fontWeight: isSelectedDate ? 'bold' : '500',
                cursor: disabled ? 'not-allowed' : 'pointer',
                backgroundColor: isSelectedDate 
                  ? colors.primary 
                  : isTodayDate && !isSelectedDate
                  ? colors.statusBg
                  : 'transparent',
                color: isSelectedDate 
                  ? 'white'
                  : !isCurrentMonth
                  ? colors.textSecondary
                  : disabled
                  ? colors.textSecondary
                  : colors.text,
                opacity: disabled ? 0.4 : !isCurrentMonth ? 0.5 : 1,
                transition: 'all 0.2s',
                position: 'relative',
              }}
              onMouseEnter={(e) => {
                if (!disabled && !isSelectedDate) {
                  e.currentTarget.style.backgroundColor = isTodayDate 
                    ? colors.statusBorder 
                    : colors.grey
                }
              }}
              onMouseLeave={(e) => {
                if (!disabled && !isSelectedDate) {
                  e.currentTarget.style.backgroundColor = isSelectedDate 
                    ? colors.primary 
                    : isTodayDate
                    ? colors.statusBg
                    : 'transparent'
                }
              }}
            >
              {date.getDate()}
            </button>
          )
        })}
      </div>

      {/* Footer Actions */}
      <div style={{ 
        display: 'flex', 
        justifyContent: 'space-between',
        marginTop: '20px',
        paddingTop: '16px',
        borderTop: `1px solid ${colors.border}`
      }}>
        <button
          onClick={() => {
            onChange('')
            onClose()
          }}
          style={{
            padding: '8px 16px',
            background: 'none',
            border: 'none',
            color: colors.primary,
            fontSize: '14px',
            fontWeight: '600',
            cursor: 'pointer',
            borderRadius: '6px',
            transition: 'background 0.2s',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = colors.grey
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
          }}
        >
          Clear
        </button>
        <button
          onClick={() => {
            goToToday()
            onChange(today.toISOString().split('T')[0])
            onClose()
          }}
          style={{
            padding: '8px 16px',
            background: 'none',
            border: 'none',
            color: colors.primary,
            fontSize: '14px',
            fontWeight: '600',
            cursor: 'pointer',
            borderRadius: '6px',
            transition: 'background 0.2s',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.backgroundColor = colors.grey
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.backgroundColor = 'transparent'
          }}
        >
          Today
        </button>
      </div>
    </div>
  )
}

