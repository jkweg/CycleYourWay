import AuthModal from '../AuthModal'
import SaveRouteModal from '../SaveRouteModal'
import GoogleMapsExportNoticeModal from '../GoogleMapsExportNoticeModal'
import OpenOnPhoneModal from '../OpenOnPhoneModal'
import PlannerOnboarding from './PlannerOnboarding'
import ProfileModal from './ProfileModal'
import LegalPage from './LegalPage'
import SharedRouteWindow from './SharedRouteWindow'
import { trackEvent } from '../lib/monitoring'

// Windows opened over the landing page and the planner.
// State and handlers live in App; the prop names match the names used there.
export default function AppWindows({
  showAuthModal,
  passwordRecovery,
  setShowAuthModal,
  showProfileModal,
  setShowProfileModal,
  setLegalDoc,
  openRideDraft,
  setAvoidMainRoads,
  setPreferAsphalt,
  setRideStyle,
  setClimbPreference,
  setLoopDistanceKm,
  showOnboarding,
  setShowOnboarding,
  legalDoc,
  showSaveRouteModal,
  loadedSavedRoute,
  isSavingRoute,
  saveError,
  shareStatus,
  closeSharedRoute,
  retrySharedRoute,
  setShowSaveRouteModal,
  handleSaveRouteConfirm,
  showGoogleMapsExportNotice,
  setShowGoogleMapsExportNotice,
  handleConfirmGoogleMapsExport,
  handleExportToGpx,
  showOpenOnPhone,
  setShowOpenOnPhone,
  openOnPhoneTarget,
  rideUrl,
  currentRouteName,
}) {
  return (
    <>
      <AuthModal
        isOpen={showAuthModal || passwordRecovery}
        onClose={() => setShowAuthModal(false)}
      />
      <ProfileModal
        isOpen={showProfileModal}
        onClose={() => setShowProfileModal(false)}
        onOpenPrivacy={() => setLegalDoc('privacy')}
        onOpenTerms={() => setLegalDoc('terms')}
        onOpenRideDraft={(draft) => {
          setShowProfileModal(false)
          openRideDraft(draft)
          trackEvent('ride_draft_opened', { status: draft.status || 'active' })
        }}
        onApplied={(profile) => {
          if (typeof profile.prefer_avoid_main_roads === 'boolean') {
            setAvoidMainRoads(profile.prefer_avoid_main_roads)
          }
          if (typeof profile.prefer_asphalt === 'boolean' || profile.surface_preference === 'asphalt') {
            setPreferAsphalt(Boolean(profile.prefer_asphalt) || profile.surface_preference === 'asphalt')
          }
          if (typeof profile.ride_style === 'string') {
            setRideStyle(profile.ride_style)
          }
          if (typeof profile.climb_preference === 'string') {
            setClimbPreference(profile.climb_preference)
          }
          if (Number.isFinite(profile.default_loop_distance_km)) {
            setLoopDistanceKm(profile.default_loop_distance_km)
          }
        }}
      />
      <PlannerOnboarding
        key={showOnboarding ? 'onboarding-open' : 'onboarding-closed'}
        isOpen={showOnboarding}
        onClose={() => setShowOnboarding(false)}
      />
      {legalDoc && (
        <LegalPage type={legalDoc} onClose={() => setLegalDoc(null)} />
      )}
      <SaveRouteModal
        key={showSaveRouteModal ? 'save-open' : 'save-closed'}
        isOpen={showSaveRouteModal}
        defaultName={
          loadedSavedRoute?.name ||
          `Trasa ${new Date().toLocaleDateString('pl-PL')}`
        }
        defaultTags={loadedSavedRoute?.tags}
        defaultFavorite={loadedSavedRoute?.isFavorite}
        canOverwrite={Boolean(loadedSavedRoute?.id)}
        isSaving={isSavingRoute}
        error={saveError}
        onClose={() => setShowSaveRouteModal(false)}
        onSave={handleSaveRouteConfirm}
      />
      <SharedRouteWindow status={shareStatus} onRetry={retrySharedRoute} onClose={closeSharedRoute} />
      <GoogleMapsExportNoticeModal
        isOpen={showGoogleMapsExportNotice}
        onClose={() => setShowGoogleMapsExportNotice(false)}
        onConfirm={handleConfirmGoogleMapsExport}
        onDownloadGpx={handleExportToGpx}
      />
      <OpenOnPhoneModal
        isOpen={showOpenOnPhone}
        onClose={() => setShowOpenOnPhone(false)}
        rideUrl={openOnPhoneTarget?.rideUrl ?? rideUrl}
        routeName={openOnPhoneTarget?.routeName ?? currentRouteName}
      />
    </>
  )
}
