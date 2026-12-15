import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { tools } from './data/tools';
import { ThemeProvider } from './hooks/useTheme';
import { LocaleProvider } from './hooks/useLocale';
import { PremiumProvider } from './hooks/usePremium';

// Components
import ToolRenderer from './components/ToolRenderer';
import DashBoard from './components/DashBoard';
import Footer from './components/Footer';
import RelatedLinks from './components/RelatedLinks';
import ToolFaq from './components/ToolFaq';
import SiteEnd from './components/SiteEnd';
import BusyNotice from './components/BusyNotice';
import NotFound from './components/NotFound';
import SharedVerdict from './components/SharedVerdict';
import SharedResult from './components/SharedResult';
import AllToolsPage from './components/AllToolsPage';
import WaitNotice from './components/WaitNotice';
import OrganizationsPage from './components/OrganizationsPage';
import PartnerSignIn from './components/PartnerSignIn';
import OrgPricingPage from './components/OrgPricingPage';
import PartnerPage from './components/PartnerPage';
import PartnerMetrics from './components/PartnerMetrics';
import PartnerAdmin from './components/PartnerAdmin';
import { SiteTailDemo } from './components/PublicProductDemo';
import RouteFocus from './components/RouteFocus';
import CrisisBox from './components/CrisisBox';

export default function App() {
  const [college] = useState("");
  const [searchTerm, setSearchTerm] = useState('');

  // Prevent layout shift when scrollbar appears/disappears
  useEffect(() => {
    document.documentElement.style.overflowY = 'scroll';
  }, []);

  return (
    <ThemeProvider>
      <LocaleProvider>
        <PremiumProvider>
        <BrowserRouter>
          <RouteFocus />
          <div className="db-app-root min-h-screen bg-white font-sans flex flex-col">
            <div className="flex-1">
              <Routes>
                <Route path="/" element={
                  <div className="min-h-screen bg-[var(--db-sand50)]">
                    <DashBoard
                      allTools={tools}
                      searchTerm={searchTerm}
                      setSearchTerm={setSearchTerm}
                    />
                  </div>
                } />
                <Route path="/verdict/:id" element={<SharedVerdict />} />
                <Route path="/r/:id" element={<SharedResult allTools={tools} />} />
                <Route path="/tools" element={<AllToolsPage allTools={tools} />} />
                <Route path="/organizations" element={<OrganizationsPage allTools={tools} />} />
                <Route path="/organizations/pricing" element={<OrgPricingPage />} />
                <Route path="/for/:partnerId" element={<PartnerPage allTools={tools} />} />
                <Route path="/for/:partnerId/:memberId" element={<PartnerPage allTools={tools} />} />
                {/* Admin first: /for/x/admin/metrics would otherwise read as member "admin"'s report. */}
                <Route path="/for/:partnerId/admin" element={<PartnerAdmin allTools={tools} />} />
                <Route path="/for/:partnerId/admin/:item" element={<PartnerAdmin allTools={tools} />} />
                <Route path="/for/:partnerId/metrics" element={<PartnerMetrics allTools={tools} />} />
                <Route path="/for/:partnerId/:memberId/metrics" element={<PartnerMetrics allTools={tools} />} />
                <Route path="/for/:partnerId/:memberId/admin" element={<PartnerAdmin allTools={tools} />} />
                <Route path="/for/:partnerId/:memberId/admin/:item" element={<PartnerAdmin allTools={tools} />} />
                <Route path="/partners" element={<Navigate replace to="/organizations" />} />
                <Route path="/partners/report" element={<Navigate replace to="/partners/sign-in" />} />
                <Route path="/partners/sign-in" element={<PartnerSignIn />} />
                {/* Retired 2026-12-03 into the example partner site (also 301s in backend/server.js). */}
                <Route path="/partners/examples" element={<Navigate replace to="/for/example-cu/admin" />} />
                <Route path="/partners/launch-kit" element={<Navigate replace to="/for/example-cu/admin" />} />
                <Route path="/partners/choose-tools" element={<Navigate replace to="/for/example-cu/admin/partner-page" />} />
                <Route path="/partners/:section" element={<Navigate replace to="/organizations" />} />
                <Route path="/partners/packages/:pkg" element={<Navigate replace to="/organizations" />} />
                <Route path="/:toolId" element={<ToolRenderer college={college} />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </div>
            {/* Above the routes so it follows the visitor between pages: how
                long an answer usually takes, and "it's ready" if they left. */}
            <WaitNotice />
            <SiteTailDemo position="top" />
            <ToolFaq />
            <RelatedLinks />
            <SiteTailDemo />
            <SiteEnd />
            <BusyNotice />
            <CrisisBox />
            <Footer />
          </div>
        </BrowserRouter>
        </PremiumProvider>
      </LocaleProvider>
    </ThemeProvider>
  );
}
