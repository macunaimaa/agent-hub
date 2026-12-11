import { useApp } from '../state/store'
import { OverviewView } from './OverviewView'
import { TodayView } from './TodayView'

/** Home: what agents decided and did today and yesterday, or every project ranked by what asks for attention. */
export function HomeView() {
  const todayOnly = useApp((s) => s.todayOnly)
  if (todayOnly) return <TodayView />
  return (
    <div className="ah-scroll">
      <div className="ah-column ah-t-page">
        <header className="ah-t-head">
          <h1 className="ah-t-title">Overview</h1>
          <p className="ah-t-sub">Every project, ranked by the signals that ask for attention, with the record each signal comes from.</p>
        </header>
        <OverviewView />
      </div>
    </div>
  )
}
