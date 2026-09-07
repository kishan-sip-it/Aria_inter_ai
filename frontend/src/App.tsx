import { Routes, Route } from 'react-router-dom';
import Header from './components/Header';
import HomePage from './pages/HomePage';
import InterviewPage from './pages/InterviewPage';
import ScorecardPage from './pages/ScorecardPage';

export default function App() {
  return (
    <div className="app">
      <div className="bg-mesh" />
      <div className="content" style={{ display: 'flex', flexDirection: 'column', minHeight: '100vh' }}>
        <Header />
        <main style={{ flex: 1 }}>
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/interview/:id" element={<InterviewPage />} />
            <Route path="/scorecard/:id" element={<ScorecardPage />} />
          </Routes>
        </main>
      </div>
    </div>
  );
}
