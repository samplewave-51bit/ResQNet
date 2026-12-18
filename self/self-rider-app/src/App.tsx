import { BrowserRouter, NavLink, Route, Routes } from 'react-router-dom';
import { Activity, FlaskConical, ShieldAlert, UserSquare2 } from 'lucide-react';
import { RideCockpit } from './pages/RideCockpit';
import { CrashCountdown } from './pages/CrashCountdown';
import { MedicalProfile } from './pages/MedicalProfile';
import { SensorLab } from './pages/SensorLab';

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/countdown" element={<CrashCountdown />} />
        <Route
          path="*"
          element={
            <div className="app-shell">
              <header className="top-bar">
                <div className="brand-mark">
                  <ShieldAlert size={20} color="#ef4444" />
                  <span>ResQNet Self</span>
                  <span className="brand-badge">45s SERVER CLOCK</span>
                </div>
              </header>

              <main>
                <Routes>
                  <Route path="/" element={<RideCockpit />} />
                  <Route path="/profile" element={<MedicalProfile />} />
                  <Route path="/lab" element={<SensorLab />} />
                </Routes>
              </main>

              <nav className="bottom-nav">
                <NavLink to="/" end className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                  <Activity size={18} />
                  <span>Cockpit</span>
                </NavLink>
                <NavLink to="/lab" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                  <FlaskConical size={18} />
                  <span>Sensor Lab</span>
                </NavLink>
                <NavLink to="/profile" className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}>
                  <UserSquare2 size={18} />
                  <span>Medical ID</span>
                </NavLink>
              </nav>
            </div>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
