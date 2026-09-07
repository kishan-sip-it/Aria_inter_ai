import { useNavigate } from 'react-router-dom';
import { BrainCircuit, Zap } from 'lucide-react';

export default function Header() {
  const navigate = useNavigate();
  return (
    <header className="header">
      <div className="header-logo" style={{ cursor: 'pointer' }} onClick={() => navigate('/')}>
        <div className="logo-icon">
          <BrainCircuit size={20} color="white" />
        </div>
        <span className="logo-text">Aria</span>
        <span className="logo-badge"><Zap size={9} style={{ display: 'inline' }} /> AI Interviewer</span>
      </div>
      <div style={{ fontSize: '0.8rem', color: 'var(--text-3)' }}>
        Powered by GPT-4o
      </div>
    </header>
  );
}
