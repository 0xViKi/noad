# ADR-0009: Optional host permissions requested at onboarding

- Status: Accepted (product owner)
- Decision: Declare `<all_urls>` under `optional_host_permissions`. Network blocking (DNR) works immediately after install. Onboarding offers "Full protection (all sites)" or per-site grants. Features that need site access are labelled as such in the UI. Reader Mode and the element picker also work through `activeTab` on user gesture.
- Firefox: webRequest blocking requires host permissions, so on Firefox the onboarding prompt is essential for any network blocking. The UI states this.
