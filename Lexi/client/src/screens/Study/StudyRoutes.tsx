/**
 * The study site (docs/QUESTIONNAIRE_SITE_PLAN.md): the pages a participant uses outside the app,
 * and the researcher's preview of the questionnaires. Mounted at /study.
 */
import React from 'react';
import { Route, Routes } from 'react-router-dom';
import { AppPage, PhonePage } from './AppPages';
import { ConsentPage, DonePage, EntryPage, HomePage } from './ParticipantPages';
import { PreviewAll, PreviewConsent, PreviewIndex, PreviewPaged } from './PreviewPages';
import WavePage from './WavePage';

const StudyRoutes: React.FC = () => (
    <Routes>
        <Route path="" element={<EntryPage />} />
        <Route path="consent" element={<ConsentPage />} />
        <Route path="home" element={<HomePage />} />
        <Route path="q/:wave" element={<WavePage />} />
        <Route path="app" element={<AppPage />} />
        <Route path="phone/:code" element={<PhonePage />} />
        <Route path="done/:wave" element={<DonePage />} />
        <Route path="preview" element={<PreviewIndex />} />
        <Route path="preview/consent" element={<PreviewConsent />} />
        <Route path="preview/:questionnaire" element={<PreviewPaged />} />
        <Route path="preview/:questionnaire/all" element={<PreviewAll />} />
        {/* the Prolific link of a later questionnaire: /study/checkin1?PROLIFIC_PID=... */}
        <Route path=":wave" element={<EntryPage />} />
    </Routes>
);

export default StudyRoutes;
