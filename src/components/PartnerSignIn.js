import React, { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import SiteHeader from './SiteHeader';
import { useTheme } from '../hooks/useTheme';
import { useDocumentHead } from '../hooks/useDocumentHead';
import { useNoindex } from '../hooks/useNoindex';
import { SignIn, adminPath } from './PartnerAdmin';
import './OrganizationsPage.css';
import './PartnerCenter.css';

// /partners/sign-in — for an organization admin who didn't keep their admin
// link (owner, 2026-12-02). The saved passkey, or the email address, says
// which organization; signing in goes straight to its Admin home.
export default function PartnerSignIn() {
  const { isDark, toggleTheme } = useTheme();
  const navigate = useNavigate();
  useDocumentHead({ title: 'Organization sign-in', description: 'Sign in to your organization’s DeftBrain admin.', canonicalPath: '/partners/sign-in' });
  useNoindex();
  useEffect(() => {
    document.body.classList.add('db-sand-page');
    return () => { document.body.classList.remove('db-sand-page'); };
  }, []);

  return (
    <main className="org-page">
      <SiteHeader isDark={isDark} onToggleTheme={toggleTheme} showCurrency={false} />
      <section className="org-section org-shell">
        <div className="org-section-heading">
          <div className="org-kicker">DEFTBRAIN FOR ORGANIZATIONS</div>
          {/* Kicker, Sign in and the email link only (owner, 2026-12-05); the heading stays for screen readers. */}
          <h1 className="sr-only">Organization sign-in</h1>
        </div>
        <SignIn onIn={pid => navigate(adminPath(pid))} />
      </section>
    </main>
  );
}
