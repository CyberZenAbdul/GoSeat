import React, { useState } from 'react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthModal } from './components/AuthModal';
import { BookingFlow, type BookingDraft } from './components/BookingFlow';
import { CoachBerthSelector } from './components/CoachBerthSelector';
import { HomePage, type SearchParams } from './components/HomePage';
import { MyBookingsDashboard } from './components/MyBookingsDashboard';
import { Navbar, type ActivePage } from './components/Navbar';
import { PnrLiveHub, type UtilityTab } from './components/PnrLiveHub';
import { SupportPage } from './components/SupportPage';
import { TrainSearchResults } from './components/TrainSearchResults';
import { calculateSegmentDurationMinutes } from './shared/railwayData';
import type { Train, TrainSearchResult, TravelClassCode, UserProfile } from './shared/types';

function getTomorrowIso(): string {
  return new Date(Date.now() + 86400000).toISOString().slice(0, 10);
}

export function App() {
  const [activePage, setActivePage] = useState<ActivePage>('home');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authOpen, setAuthOpen] = useState(false);

  // Search state
  const [searchParams, setSearchParams] = useState<SearchParams>({
    from: 'NDLS',
    to: 'MMCT',
    date: getTomorrowIso(),
    returnDate: '',
    travelClass: 'ALL',
    quota: 'GN',
  });

  // Active Coach & Berth selection context
  const [coachContext, setCoachContext] = useState<{
    train: TrainSearchResult;
    classCode: TravelClassCode;
    coachCode?: string;
    journeyDate: string;
    quota: SearchParams['quota'];
  } | null>(null);

  // Active Booking Flow context
  const [bookingDraft, setBookingDraft] = useState<BookingDraft | null>(null);

  // Utility hub deep-link state
  const [utilityTab, setUtilityTab] = useState<UtilityTab>('pnr');
  const [utilityPnr, setUtilityPnr] = useState<string>('');
  const [utilityTrainNo, setUtilityTrainNo] = useState<string>('12952');

  const scrollToTop = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigate = (page: ActivePage) => {
    setCoachContext(null);
    setBookingDraft(null);
    setActivePage(page);
    scrollToTop();
  };

  const handleRunSearch = (params: SearchParams) => {
    setSearchParams(params);
    setCoachContext(null);
    setBookingDraft(null);
    setActivePage('search');
    scrollToTop();
  };

  const handleInspectDirectTrain = (train: Train, classCode: TravelClassCode) => {
    const first = train.stops[0];
    const last = train.stops[train.stops.length - 1];
    const durationMinutes = calculateSegmentDurationMinutes(
      first.departureTime === 'DEST' ? first.arrivalTime : first.departureTime,
      first.day,
      last.arrivalTime === 'SOURCE' ? last.departureTime : last.arrivalTime,
      last.day
    );
    const searchResult: TrainSearchResult = {
      trainNumber: train.trainNumber,
      trainName: train.trainName,
      category: train.category,
      zone: train.zone,
      runningDays: train.runningDays,
      pantryAvailable: train.pantryAvailable,
      fromStation: first,
      toStation: last,
      durationMinutes,
      distanceKm: last.distanceKm,
      stopsBetween: train.stops,
      coachComposition: train.coachComposition,
      classes: train.classes,
      imageKey: train.imageKey,
      providerMode: 'sandbox',
    };

    setSearchParams((prev) => ({
      ...prev,
      from: first.stationCode,
      to: last.stationCode,
      travelClass: classCode,
    }));
    setBookingDraft(null);
    setCoachContext({
      train: searchResult,
      classCode,
      journeyDate: searchParams.date,
      quota: searchParams.quota,
    });
    setActivePage('search');
    scrollToTop();
  };

  const handleQuickPnr = (pnr: string) => {
    setUtilityTab('pnr');
    setUtilityPnr(pnr);
    setCoachContext(null);
    setBookingDraft(null);
    setActivePage('pnr-live');
    scrollToTop();
  };

  const handleQuickLiveTrain = (trainNumber: string) => {
    setUtilityTab('live');
    setUtilityTrainNo(trainNumber);
    setCoachContext(null);
    setBookingDraft(null);
    setActivePage('pnr-live');
    scrollToTop();
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-[#0B1F3A]">
      <Navbar
        activePage={activePage}
        onNavigate={handleNavigate}
        user={user}
        onOpenAuth={() => setAuthOpen(true)}
      />

      <main>
        {bookingDraft ? (
          <BookingFlow
            draft={bookingDraft}
            user={user}
            onOpenAuth={() => setAuthOpen(true)}
            onBackToCoach={() => {
              setBookingDraft(null);
              scrollToTop();
            }}
            onGoToBookings={() => handleNavigate('bookings')}
          />
        ) : coachContext ? (
          <CoachBerthSelector
            train={coachContext.train}
            initialClassCode={coachContext.classCode}
            initialCoachCode={coachContext.coachCode}
            journeyDate={coachContext.journeyDate}
            quota={coachContext.quota}
            onBack={() => {
              setCoachContext(null);
              scrollToTop();
            }}
            onProceed={(payload) => {
              setBookingDraft({
                ...payload,
                returnDate: searchParams.returnDate || undefined,
              });
              scrollToTop();
            }}
          />
        ) : activePage === 'home' ? (
          <HomePage
            initialSearch={searchParams}
            onSearch={handleRunSearch}
            onQuickPnr={handleQuickPnr}
            onQuickLiveTrain={handleQuickLiveTrain}
            onInspectTrainCoach={handleInspectDirectTrain}
            onNavigate={handleNavigate}
          />
        ) : activePage === 'search' ? (
          <TrainSearchResults
            searchParams={searchParams}
            onUpdateSearch={handleRunSearch}
            onSelectTrainClass={(train, classCode, preferredCoach) => {
              setCoachContext({
                train,
                classCode,
                coachCode: preferredCoach,
                journeyDate: searchParams.date,
                quota: searchParams.quota,
              });
              scrollToTop();
            }}
            user={user}
            onOpenAuth={() => setAuthOpen(true)}
          />
        ) : activePage === 'pnr-live' ? (
          <PnrLiveHub
            initialTab={utilityTab}
            initialPnr={utilityPnr}
            initialTrainNumber={utilityTrainNo}
            onInspectCoach={handleInspectDirectTrain}
          />
        ) : activePage === 'bookings' ? (
          <MyBookingsDashboard
            user={user}
            onOpenAuth={() => setAuthOpen(true)}
            onQuickSearchRoute={handleRunSearch}
          />
        ) : activePage === 'support' ? (
          <SupportPage user={user} />
        ) : (
          <AdminDashboard user={user} onUserChange={setUser} />
        )}
      </main>

      <AuthModal
        isOpen={authOpen}
        onClose={() => setAuthOpen(false)}
        user={user}
        onUserChange={setUser}
      />
    </div>
  );
}

export default App;
