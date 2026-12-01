import { HashRouter, Route, Routes } from 'react-router-dom'
import { AppShell } from './components/AppShell'
import { Overview } from './pages/Overview'
import { Overrides } from './pages/Overrides'
import { ThresholdTest } from './pages/ThresholdTest'
import { PriceUpdates } from './pages/PriceUpdates'
import { PriceHistory } from './pages/PriceHistory'
import { Recommendations } from './pages/Recommendations'
import { Setup } from './pages/Setup'
import { PriceSimulator } from './pages/PriceSimulator'
import { SIMULATOR } from './data/mockData'
import { UI } from './lib/config'
import { RebateDashboard } from './pages/RebateDashboard'
import { TradeCalendar } from './pages/TradeCalendar'
import { SalesAnalytics } from './pages/SalesAnalytics'
import { TradeAnalytics } from './pages/TradeAnalytics'

export default function App() {
  return (
    <HashRouter>
      <Routes>
        <Route element={<AppShell />}>
          <Route path="/" element={<Overview />} />
          {UI.tradeSuite && <Route path="/dashboard" element={<RebateDashboard />} />}
          {UI.tradeSuite && <Route path="/trade-calendar" element={<TradeCalendar />} />}
          {UI.tradeSuite && <Route path="/sales-analytics" element={<SalesAnalytics />} />}
          {UI.tradeSuite && <Route path="/trade-analytics" element={<TradeAnalytics />} />}
          <Route path="/overrides" element={<Overrides />} />
          <Route path="/threshold-test" element={<ThresholdTest />} />
          {SIMULATOR && <Route path="/price-simulator" element={<PriceSimulator />} />}
          <Route path="/price-updates" element={<PriceUpdates />} />
          <Route path="/price-history" element={<PriceHistory />} />
          <Route path="/recommendations" element={<Recommendations />} />
          <Route path="/setup" element={<Setup />} />
        </Route>
      </Routes>
    </HashRouter>
  )
}
