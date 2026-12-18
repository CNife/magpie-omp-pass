import ael
import ael.impl
import ael.ref

ael.Interface("magpie_plugin_contract") {
    mechanism = "plugin"
    compatibility = "Magpie plugin host expects config, auth, and provider hook shapes."
    title = "Magpie plugin contract"
    statement = "Magpie loads the module, applies config, and invokes auth and provider hooks."
}

ael.Interface("stencil_auth_api") {
    mechanism = "api"
    compatibility = "Unofficial Stencil OAuth endpoints; changes may break sign-in or token renewal."
    title = "Stencil auth API"
    statement = "Exposes OAuth authorize, token, and userinfo endpoints used for Stencil account sign-in."
}

ael.Interface("stencil_cloud_api") {
    mechanism = "api"
    compatibility = "Unofficial Stencil usage and model endpoints without a published stability contract."
    title = "Stencil cloud API"
    statement = "Exposes plan usage and live model catalog endpoints for OMP Pass accounts."
}

ael.Component("omp_pass_plugin") {
    runtime = "magpie_plugin_module"
    title = "OMP Pass plugin"
    statement = "Registers the omp-pass provider with Magpie and coordinates sign-in, usage, and model hooks."
    implements = [ref.interface("magpie_plugin_contract")]
    satisfies = [ref.requirement("provider_registration"), ref.requirement("credential_loading")]
}

ael.Component("config_surface") {
    parent = ref.component("omp_pass_plugin")
    title = "Plugin configuration surface"
    statement = "Declares provider defaults, credential loading, and available authentication method descriptors."
    satisfies = [ref.requirement("provider_registration"), ref.requirement("credential_loading")]
}

ael.Component("oauth_login") {
    parent = ref.component("omp_pass_plugin")
    title = "Stencil OAuth login"
    statement = "Runs PKCE browser sign-in over loopback and renews OAuth access tokens using refresh tokens."
    uses = [ael.Use(ref.component("stencil_auth")) { purpose = "Authorizes users and exchanges or refreshes OAuth tokens", via = [ref.interface("stencil_auth_api")] }]
    consumes = [ref.interface("stencil_auth_api")]
    satisfies = [ref.requirement("oauth_signin"), ref.requirement("token_renewal"), ref.requirement("credential_expiry_semantics")]
    preserves = [ref.invariant("oauth_state_match"), ref.invariant("expired_only_on_auth_rejection"), ref.invariant("listener_closed_after_signin")]
}

ael.Component("usage_card") {
    parent = ref.component("omp_pass_plugin")
    title = "Usage card reader"
    statement = "Reads plan usage and maps capacity windows into display rows for the account card."
    uses = [ael.Use(ref.component("stencil_cloud")) { purpose = "Reads /v1/usage plan and window data", via = [ref.interface("stencil_cloud_api")] }]
    consumes = [ref.interface("stencil_cloud_api")]
    satisfies = [ref.requirement("usage_windows_card"), ref.requirement("credential_expiry_semantics")]
    preserves = [ref.invariant("no_upstream_call_without_credential"), ref.invariant("expired_only_on_auth_rejection"), ref.invariant("usage_percent_within_range")]
}

ael.Component("model_catalog") {
    parent = ref.component("omp_pass_plugin")
    title = "Model catalog resolver"
    statement = "Resolves live provider models, filters API-key launch-grant restrictions, and preserves fallback models."
    uses = [ael.Use(ref.component("stencil_cloud")) { purpose = "Reads /v1/models and API-key launch-grant usage state", via = [ref.interface("stencil_cloud_api")] }]
    consumes = [ref.interface("stencil_cloud_api")]
    satisfies = [ref.requirement("live_model_catalog"), ref.requirement("launch_grant_model_filter"), ref.requirement("credential_expiry_semantics")]
    preserves = [ref.invariant("no_upstream_call_without_credential"), ref.invariant("expired_only_on_auth_rejection"), ref.invariant("valid_model_list_or_fallback")]
}

ael.Component("stencil_auth") {
    external = True
    title = "Stencil auth service"
    statement = "Hosts Stencil OAuth authorization, token exchange, token refresh, and userinfo endpoints."
    implements = [ref.interface("stencil_auth_api")]
}

ael.Component("stencil_cloud") {
    external = True
    title = "Stencil cloud service"
    statement = "Hosts OMP Pass plan usage and live model catalog HTTP endpoints."
    implements = [ref.interface("stencil_cloud_api")]
}

ael.Component("verification_harness") {
    runtime = "local_mock_proxy"
    title = "Verification mock harness"
    statement = "Runs a local HTTPS mock for Stencil auth and cloud behind a CONNECT proxy for isolated Magpie verification."
    satisfies = [ref.requirement("repeatable_local_verification")]
    preserves = [ref.invariant("mock_intercepts_only_stencil")]
}

ael.Requirement("provider_registration") {
    title = "Provider registration"
    statement = "Plugin registers omp-pass with OpenAI-compatible defaults and fourteen fallback models while preserving user settings."
}

ael.Requirement("credential_loading") {
    title = "Credential loading"
    statement = "Loader returns the API base and bearer key for OAuth or API credentials, or an empty object."
}

ael.Requirement("oauth_signin") {
    title = "OAuth account sign-in"
    statement = "Users sign in through Stencil OAuth PKCE over a loopback callback and receive saved token credentials."
}

ael.Requirement("token_renewal") {
    title = "OAuth token renewal"
    statement = "Expired OAuth access tokens refresh through the token endpoint while preserving refresh tokens when unrotated."
}

ael.Requirement("usage_windows_card") {
    title = "Plan usage card"
    statement = "Usage reads report plan status, rolling and weekly windows, launch allowance, and past-due state."
}

ael.Requirement("live_model_catalog") {
    title = "Live model catalog"
    statement = "Authenticated accounts receive mapped live models and keep previous models during non-auth upstream failures."
}

ael.Requirement("launch_grant_model_filter") {
    title = "Launch-grant model filter"
    statement = "API-key accounts with an active launch grant see only included-pool models in the resolved catalog."
}

ael.Requirement("credential_expiry_semantics") {
    title = "Credential expiry signal"
    statement = "Rejected credentials mark the account expired while transient upstream failures preserve the current sign-in."
}

ael.Requirement("repeatable_local_verification") {
    title = "Repeatable local verification"
    statement = "End-to-end verification drives real Magpie against a local HTTPS mock and proxy that replace Stencil hosts."
}

ael.Constraint("preserve_user_config") {
    category = "policy"
    scope = [ref.component("config_surface")]
    title = "Preserve user configuration"
    statement = "Provider configuration fills missing defaults and merges fallback models without overwriting user-provided values."
}

ael.Constraint("single_file_no_runtime_deps") {
    category = "resource"
    scope = [ref.component("omp_pass_plugin")]
    title = "Single file with built-ins"
    statement = "The plugin ships as one ESM module using only Node built-ins and declares no runtime dependencies."
}

ael.Constraint("oauth_loopback_only") {
    category = "security"
    scope = [ref.component("oauth_login")]
    title = "Loopback-only OAuth callback"
    statement = "OAuth callback listeners bind only to a random 127.0.0.1 loopback port, never a public interface."
}

ael.Constraint("unofficial_stencil_boundary") {
    category = "compatibility"
    scope = [ref.component("oauth_login"), ref.component("usage_card"), ref.component("model_catalog")]
    title = "Unofficial upstream boundary"
    statement = "The plugin depends on unofficial Stencil endpoints, fields, and public OAuth client behavior without a stability contract."
}

ael.Invariant("oauth_state_match") {
    category = "security"
    scope = [ref.component("oauth_login")]
    title = "OAuth state check"
    statement = "The callback server accepts a code only when the returned state matches the issued sign-in state."
}

ael.Invariant("listener_closed_after_signin") {
    category = "liveness"
    scope = [ref.component("oauth_login")]
    title = "Callback listener cleanup"
    statement = "Every OAuth loopback listener closes after success, provider error, timeout, cancellation, or exchange failure."
}

ael.Invariant("expired_only_on_auth_rejection") {
    category = "safety"
    scope = [ref.component("oauth_login"), ref.component("usage_card"), ref.component("model_catalog")]
    title = "Expire only on auth rejection"
    statement = "Only 401, 403, or invalid_grant marks sign-in expired; outages and malformed replies preserve credentials."
}

ael.Invariant("no_upstream_call_without_credential") {
    category = "safety"
    scope = [ref.component("usage_card"), ref.component("model_catalog")]
    title = "No call without credential"
    statement = "Usage and model reads without a credential return local fallback or error and never call upstream."
}

ael.Invariant("usage_percent_within_range") {
    category = "safety"
    scope = [ref.component("usage_card")]
    title = "Bounded usage percentages"
    statement = "Every emitted usage window has a used percentage between zero and one hundred inclusive."
}

ael.Invariant("valid_model_list_or_fallback") {
    category = "safety"
    scope = [ref.component("model_catalog")]
    title = "Valid model list or fallback"
    statement = "Model resolution maps live data only when every entry has a non-empty string id, otherwise returning previous models."
}

ael.Invariant("mock_intercepts_only_stencil") {
    category = "safety"
    scope = [ref.component("verification_harness")]
    title = "Mock intercepts only Stencil"
    statement = "The verification proxy intercepts only cloud.stencil.so and auth.stencil.so and tunnels every other CONNECT host unchanged."
}

ael.Assumption("stencil_accepts_public_clients") {
    title = "Stencil accepts public PKCE clients"
    statement = "Stencil OAuth continues accepting public client_id omp with PKCE S256 over loopback redirects."
    if_broken = "Browser sign-in fails at the authorize or token endpoint until a new client registration is supported."
}

ael.Assumption("launch_grant_fields_meaning") {
    title = "Launch-grant fields keep meaning"
    statement = "Stencil usage and model responses continue exposing launchGrantActive and poolTier fields used for filtering."
    if_broken = "API-key accounts either keep models that return 403 or filter out models they may call."
}

ael.Assumption("magpie_persists_auth_result") {
    title = "Magpie persists auth results"
    statement = "Magpie stores the auth result returned by callback and calls auth.refresh before using expired access tokens."
    if_broken = "Users lose credentials between requests or cannot recover from expired access tokens without manual login."
}

ael.State(ref.component("model_catalog"), "snapshot_catalog") {
    form = "model"
    persistence = "memory"
    access = "owner_only"
    concurrency = "immutable"
    title = "Bundled model snapshot"
    statement = "The immutable bundled catalog of fourteen models seeds provider defaults and outage fallbacks."
}

ael.Operation(ref.component("config_surface"), "declare_provider") {
    title = "Declare provider defaults"
    statement = "Fills provider name, npm package, API base, and bundled models without replacing existing user configuration."
    post = ["Missing omp-pass provider fields receive built-in defaults.", "User-provided extra models remain in the merged model map."]
    satisfies = [ref.requirement("provider_registration")]
}

ael.Operation(ref.component("config_surface"), "load_auth") {
    title = "Load credential"
    statement = "Maps OAuth access or API key credentials onto the OpenAI-compatible base URL and API key."
    post = ["Valid OAuth and API credentials return baseURL and apiKey.", "Missing credentials return an empty object."]
    satisfies = [ref.requirement("credential_loading")]
}

ael.Operation(ref.component("oauth_login"), "create_pkce") {
    title = "Create PKCE pair"
    statement = "Generates a random base64url verifier and its SHA-256 S256 challenge for OAuth authorization."
    post = ["Verifier uses base64url alphabet within the allowed length.", "Challenge is the base64url SHA-256 digest of the verifier."]
    satisfies = [ref.requirement("oauth_signin")]
    preserves = [ref.invariant("oauth_state_match")]
}

ael.Operation(ref.component("oauth_login"), "begin_login") {
    title = "Build authorize URL"
    statement = "Builds the Stencil authorize URL with client id, loopback redirect, scope, state, and PKCE challenge."
    post = ["Authorize URL targets Stencil with response_type code and S256 challenge method."]
    satisfies = [ref.requirement("oauth_signin")]
}

ael.Operation(ref.component("oauth_login"), "wait_callback") {
    title = "Await loopback callback"
    statement = "Serves the loopback callback, validates state, resolves the authorization code, and closes the listener."
    pre = ["A loopback HTTP server is listening on a random 127.0.0.1 port."]
    post = ["A matching state with a code resolves the code promise and closes the listener.", "Mismatched state answers 400 without ending the wait.", "Timeout, cancellation, provider error, and invalid request paths close the listener."]
    effects = ["io"]
    errors = {
        StateMismatch = "Returns HTTP 400 and keeps waiting for a callback carrying the issued state."
        ProviderError = "Rejects with the provider description and closes the listener."
        Timeout = "Rejects after the callback timeout and closes the listener."
        Canceled = "Rejects with cancellation and closes the listener."
    }
    satisfies = [ref.requirement("oauth_signin")]
    preserves = [ref.invariant("oauth_state_match"), ref.invariant("listener_closed_after_signin")]
}

ael.Operation(ref.component("oauth_login"), "exchange_code") {
    title = "Exchange authorization code"
    statement = "Exchanges the authorization code and PKCE verifier for access and refresh tokens at the token endpoint."
    pre = ["Callback returned a code matching the issued state."]
    post = ["Successful response returns access token, refresh token, and expiry timestamp."]
    effects = ["io"]
    errors = {
        TokenRejected = "Throws an error containing the upstream error detail; no auth result is returned."
        MissingAccessToken = "Throws when the token response omits access_token."
    }
    satisfies = [ref.requirement("oauth_signin")]
}

ael.Operation(ref.component("oauth_login"), "read_userinfo") {
    title = "Read optional userinfo"
    statement = "Fetches optional account profile fields with a short timeout and returns an empty object on any failure."
    effects = ["io"]
    errors = {
        Unavailable = "Returns an empty object so sign-in continues without profile fields."
    }
    satisfies = [ref.requirement("oauth_signin")]
}

ael.Operation(ref.component("oauth_login"), "assemble_auth") {
    title = "Assemble auth result"
    statement = "Builds a success auth result with tokens, expiry, and available account id, uid, email, and name."
    post = ["Result type is success and includes access, refresh, and expires fields."]
    satisfies = [ref.requirement("oauth_signin")]
}

ael.Operation(ref.component("oauth_login"), "refresh_token") {
    title = "Refresh access token"
    statement = "Refreshes an OAuth access token, keeping the previous refresh token when the server does not rotate it."
    pre = ["Stored OAuth auth contains a non-empty refresh token."]
    post = ["Returns new access token, refresh token, and expiry timestamp."]
    effects = ["io"]
    errors = {
        MissingRefreshToken = "Throws an expired sign-in error when no refresh token is stored."
        InvalidGrant = "401, 403, invalid_grant, or invalid_token marks sign-in expired."
        UpstreamOutage = "5xx or network failure throws without marking sign-in expired."
    }
    satisfies = [ref.requirement("token_renewal"), ref.requirement("credential_expiry_semantics")]
    preserves = [ref.invariant("expired_only_on_auth_rejection")]
}

ael.Operation(ref.component("usage_card"), "query_usage") {
    title = "Query plan usage"
    statement = "Reads /v1/usage with the bearer credential and classifies rejection, outage, or valid usage response."
    pre = ["Stored OAuth or API credential provides a non-empty bearer token."]
    post = ["Valid usage response maps into plan and window rows.", "401 or 403 returns an expired sign-in error without windows.", "5xx, network, and non-JSON failures return an error without marking sign-in expired."]
    effects = ["io"]
    errors = {
        MissingCredential = "Returns a local error without calling upstream."
        AuthRejected = "401 or 403 returns signIn expired and empty windows."
        UpstreamOutage = "Returns an error message and empty windows while leaving signIn unset."
    }
    satisfies = [ref.requirement("usage_windows_card"), ref.requirement("credential_expiry_semantics")]
    preserves = [ref.invariant("no_upstream_call_without_credential"), ref.invariant("expired_only_on_auth_rejection")]
}

ael.Operation(ref.component("usage_card"), "shape_usage") {
    title = "Shape usage rows"
    statement = "Maps plan status and rolling or weekly windows into card rows with clamped percentages and reset times."
    post = ["none and canceled statuses return No active omp pass with no windows.", "Exhausted windows report 100 and finite fractions clamp between 0 and 100.", "Malformed windows are skipped individually.", "An active launch grant adds an aside row."]
    satisfies = [ref.requirement("usage_windows_card")]
    preserves = [ref.invariant("usage_percent_within_range")]
}

ael.Operation(ref.component("model_catalog"), "boot_defaults") {
    title = "Build fallback defaults"
    statement = "Converts the bundled fourteen-model snapshot into provider model rows keyed by model id."
    reads = [ref.component("model_catalog").state("snapshot_catalog")]
    post = ["Returned map contains fourteen model rows matching the bundled snapshot."]
    satisfies = [ref.requirement("provider_registration"), ref.requirement("live_model_catalog")]
}

ael.Operation(ref.component("model_catalog"), "map_model_row") {
    title = "Map model row"
    statement = "Converts upstream model metadata into provider row fields for limits, costs, modalities, and capabilities."
    post = ["Row id and name come from upstream metadata with name falling back to id.", "Capabilities and modalities reflect vision, audio, reasoning, and tool flags.", "Every row declares OpenAI and Anthropic compatible aliases in also."]
    satisfies = [ref.requirement("live_model_catalog")]
}

ael.Operation(ref.component("model_catalog"), "resolve_models") {
    title = "Resolve provider models"
    statement = "Fetches live models for authenticated accounts, filters launch-grant API-key accounts, and preserves fallback models on failure."
    pre = ["Caller supplies the current provider model map when available."]
    post = ["OAuth accounts fetch only /v1/models with the OAuth bearer token.", "API-key accounts also read usage to detect an active launch grant and filter to included models.", "Missing credentials return previous models without calling upstream.", "401 or 403 throws a signIn expired error.", "Other failures or malformed payloads return the previous provider models."]
    effects = ["io"]
    errors = {
        MissingCredential = "Returns provider models without calling upstream."
        AuthRejected = "401 or 403 throws an error carrying signIn expired."
        InvalidPayload = "Non-array data or blank model ids return previous provider models."
        UpstreamOutage = "Network errors, non-OK responses, and non-JSON bodies return previous provider models."
    }
    satisfies = [ref.requirement("live_model_catalog"), ref.requirement("launch_grant_model_filter"), ref.requirement("credential_expiry_semantics")]
    preserves = [ref.invariant("no_upstream_call_without_credential"), ref.invariant("expired_only_on_auth_rejection"), ref.invariant("valid_model_list_or_fallback")]
}

ael.Flow("oauth_signin_flow") {
    mode = "pipeline"
    trigger = ref.component("oauth_login").operation("create_pkce")
    title = "OAuth browser sign-in"
    statement = "Creates PKCE material, runs the loopback callback exchange, reads optional profile fields, and returns saved auth."
    steps = [
        ref.component("oauth_login").operation("create_pkce"),
        ref.component("oauth_login").operation("begin_login"),
        ref.component("oauth_login").operation("wait_callback"),
        ref.component("oauth_login").operation("exchange_code"),
        ref.component("oauth_login").operation("read_userinfo"),
        ref.component("oauth_login").operation("assemble_auth"),
    ]
    effects = ["io"]
    satisfies = [ref.requirement("oauth_signin")]
    preserves = [ref.invariant("oauth_state_match"), ref.invariant("listener_closed_after_signin")]
}

ael.Operation(ref.component("verification_harness"), "serve_mock_boundary") {
    title = "Serve mock boundary"
    statement = "Serves the local Stencil HTTPS mock and the CONNECT proxy that tunnels non-Stencil hosts unchanged."
    post = ["Stencil auth and cloud hosts route to the local HTTPS mock.", "Every other CONNECT host opens a direct tunnel to the original host.", "Requests are logged to the run directory request log."]
    effects = ["io"]
    satisfies = [ref.requirement("repeatable_local_verification")]
    preserves = [ref.invariant("mock_intercepts_only_stencil")]
}

ael.Decision("single_file_plugin") {
    title = "Keep a single-file plugin"
    statement = "Plugin logic stays in one dependency-free ESM module loaded directly by the Magpie plugin host."
    rationale = "Magpie installs the repository entry file directly, so a build step or runtime dependencies would add update risk without runtime benefit."
    governs = [ref.component("omp_pass_plugin"), ref.constraint("single_file_no_runtime_deps")]
    rejected_alternatives = {
        typescript_build = "A compiled package would require release artifacts and risk shipping stale output to GitHub installs."
        bundled_dependencies = "Runtime dependencies enlarge install and update surface for a single provider adapter."
    }
}

ael.Decision("public_pkce_loopback") {
    title = "Use public PKCE loopback OAuth"
    statement = "Sign-in uses public client_id omp, PKCE S256, and a random 127.0.0.1 loopback callback."
    rationale = "A desktop plugin cannot protect a client secret, and loopback avoids certificate provisioning while keeping the callback local."
    governs = [ref.component("oauth_login"), ref.component("oauth_login").operation("create_pkce"), ref.component("oauth_login").operation("begin_login"), ref.component("oauth_login").operation("wait_callback"), ref.constraint("oauth_loopback_only")]
    motivated_by = [ref.requirement("oauth_signin")]
    assumes = [ref.assumption("stencil_accepts_public_clients")]
    rejected_alternatives = {
        embedded_client_secret = "Any secret shipped inside a desktop plugin is extractable and conflicts with the public client model."
        https_local_callback = "Local HTTPS requires a trusted certificate the plugin cannot provision for an arbitrary port."
    }
}

ael.Decision("auth_rejection_only_expiry") {
    title = "Expire only on auth rejection"
    statement = "Only explicit credential rejection marks sign-in expired; outages and malformed responses preserve the stored login."
    rationale = "Transient upstream failures are recoverable and forcing re-login on every 5xx or network error would lose valid credentials."
    governs = [ref.component("usage_card").operation("query_usage"), ref.component("oauth_login").operation("refresh_token"), ref.component("model_catalog").operation("resolve_models"), ref.invariant("expired_only_on_auth_rejection")]
    motivated_by = [ref.requirement("credential_expiry_semantics")]
    rejected_alternatives = {
        expire_on_any_failure = "Treating network errors or 5xx responses as expiry would log users out during ordinary outages."
    }
}

ael.Decision("launch_grant_included_filter") {
    title = "Filter launch-grant API keys"
    statement = "API-key accounts with an active launch grant receive only included-pool models from the live catalog."
    rationale = "Upstream rejects non-included models with 403 grant_client_restricted, so filtering prevents users from selecting guaranteed failures."
    governs = [ref.component("model_catalog").operation("resolve_models"), ref.requirement("launch_grant_model_filter")]
    assumes = [ref.assumption("launch_grant_fields_meaning")]
    rejected_alternatives = {
        rely_on_upstream_403 = "Users would repeatedly select models that always fail with grant_client_restricted."
    }
}

ael.Decision("keep_previous_models_on_failure") {
    title = "Preserve previous models"
    statement = "Live model resolution returns previous models or fallback snapshot instead of clearing the catalog on transient failures."
    rationale = "Keeping the prior catalog lets existing sessions continue and avoids erasing the bundled defaults during brief upstream outages."
    governs = [ref.component("model_catalog").operation("resolve_models"), ref.invariant("valid_model_list_or_fallback")]
    motivated_by = [ref.requirement("live_model_catalog")]
    rejected_alternatives = {
        clear_models_on_failure = "An outage would remove selectable models and interrupt in-progress agent sessions."
        return_partial_live_data = "Dropping malformed entries would silently hide valid catalog models instead of using a known-good list."
    }
}

ael.Decision("push_to_main_release") {
    title = "Release from main tags"
    statement = "Releases publish directly from main with SemVer tags and no npm package or built artifacts."
    rationale = "Magpie installs the GitHub repository and compares commits for updates, so direct main releases keep the documented install path simple."
    governs = [ref.component("omp_pass_plugin")]
    rejected_alternatives = {
        npm_publish = "Registry publishing adds release work while GitHub installs already update from repository commits."
        release_bundles = "Magpie executes the repository module directly, so bundled artifacts duplicate source without value."
    }
}

ael.Decision("verification_both_tests_and_skill") {
    title = "Verify with tests and Magpie runs"
    statement = "Unit tests pin hook behavior while the verification skill drives real Magpie CLI and gateway paths."
    rationale = "Stubbed fetch tests cannot prove plugin loading, provider registration, or CLI surfaces behave the same inside Magpie."
    governs = [ref.component("omp_pass_plugin"), ref.component("verification_harness")]
    rejected_alternatives = {
        unit_tests_only = "Stubbed tests miss plugin host integration regressions such as provider loading and gateway model exposure."
        manual_magpie_runs_only = "Ad hoc runs without fixed evidence and cleanup cannot guard failure scenarios deterministically."
    }
}

impl.Bind(ref.component("omp_pass_plugin")) {
    owns = [impl.glob("index.mjs")]
    code = [impl.symbol("createPlugin"), impl.symbol("requestJson"), impl.symbol("requestSignal"), impl.symbol("bearerOf")]
}

impl.Bind(ref.component("model_catalog").state("snapshot_catalog")) {
    code = [impl.symbol("SNAPSHOT")]
}

impl.Bind(ref.component("verification_harness")) {
    owns = [impl.glob(".agents/skills/verify-omp-pass/scripts/*.mjs")]
}

impl.Bind(ref.requirement("provider_registration")) {
    verified_by = [
        impl.symbol("config::declares_the_omp_pass_provider_with_the_14_model_fallback_snapshot"),
        impl.symbol("config::keeps_user_configured_name_npm_api_and_extra_models"),
    ]
}

impl.Bind(ref.requirement("credential_loading")) {
    verified_by = [impl.symbol("loader::maps_oauth_access_tokens_and_api_keys_onto_the_openai_compatible_base")]
}

impl.Bind(ref.requirement("oauth_signin")) {
    verified_by = [
        impl.symbol("oauth_pkce::creates_a_base64url_verifier_and_its_s256_challenge"),
        impl.symbol("oauth_pkce::starts_a_loopback_authorize_url_and_completes_the_code_exchange"),
        impl.symbol("oauth_pkce::still_signs_in_when_userinfo_is_unavailable"),
    ]
}

impl.Bind(ref.requirement("token_renewal")) {
    verified_by = [
        impl.symbol("refresh::rotates_refresh_tokens_and_returns_a_fresh_access_token"),
        impl.symbol("refresh::keeps_the_old_refresh_token_when_the_server_does_not_rotate_it"),
    ]
}

impl.Bind(ref.requirement("usage_windows_card")) {
    verified_by = [
        impl.symbol("usage::maps_active_pro_plan_windows_and_identifies_the_account"),
        impl.symbol("usage::handles_zero_usage_with_null_resetsat_and_adds_the_launch_allowance_aside"),
        impl.symbol("usage::keeps_plan_and_windows_for_past_due_and_marks_it_in_the_plan_text"),
        impl.symbol("usage::returns_no_active_pass_for_none_and_canceled_plans"),
    ]
}

impl.Bind(ref.requirement("live_model_catalog")) {
    verified_by = [
        impl.symbol("models::maps_live_models_and_uses_the_oauth_token_without_an_extra_usage_call"),
        impl.symbol("models::keeps_the_previous_model_list_on_other_failures"),
    ]
}

impl.Bind(ref.requirement("launch_grant_model_filter")) {
    verified_by = [
        impl.symbol("models::filters_an_api_key_account_to_included_models_while_the_launch_grant_is_active"),
        impl.symbol("models::keeps_all_models_for_an_api_key_once_the_launch_grant_is_inactive_or_unreadable"),
    ]
}

impl.Bind(ref.requirement("credential_expiry_semantics")) {
    verified_by = [
        impl.symbol("usage::marks_401_and_403_as_expired_without_windows"),
        impl.symbol("usage::keeps_the_sign_in_on_5xx_network_errors_and_non_json_answers"),
        impl.symbol("models::marks_401_and_403_as_expired"),
        impl.symbol("refresh::marks_invalid_grant_and_missing_refresh_tokens_as_expired"),
        impl.symbol("refresh::does_not_mark_5xx_refresh_failures_as_expired"),
    ]
}

impl.Bind(ref.requirement("repeatable_local_verification")) {
    verified_by = [
        impl.file(".agents/skills/verify-omp-pass/features/install-and-config.md", "Drives local install through the mock boundary"),
        impl.file(".agents/skills/verify-omp-pass/features/sign-in.md", "Drives OAuth and API-key sign-in through the mock boundary"),
    ]
}

impl.Bind(ref.constraint("preserve_user_config")) {
    verified_by = [impl.symbol("config::keeps_user_configured_name_npm_api_and_extra_models")]
}

impl.Bind(ref.constraint("oauth_loopback_only")) {
    verified_by = [impl.symbol("oauth_pkce::starts_a_loopback_authorize_url_and_completes_the_code_exchange")]
}

impl.Bind(ref.constraint("single_file_no_runtime_deps")) {
    unverified = [impl.Gap {reason = "No automated repository test asserts the package manifest has no runtime dependencies."}]
}

impl.Bind(ref.constraint("unofficial_stencil_boundary")) {
    unverified = [impl.Gap {reason = "Upstream compatibility can only be observed against the live Stencil service, not local tests."}]
}

impl.Bind(ref.invariant("oauth_state_match")) {
    verified_by = [impl.symbol("oauth_pkce::rejects_a_mismatched_state_without_ending_the_wait_then_accepts_the_real_callback")]
    unverified = [impl.Gap {reason = "The mismatch test never asserts that the token endpoint received no request for the rejected callback."}]
}

impl.Bind(ref.invariant("listener_closed_after_signin")) {
    verified_by = [
        impl.symbol("oauth_pkce::starts_a_loopback_authorize_url_and_completes_the_code_exchange"),
        impl.symbol("oauth_pkce::rejects_a_mismatched_state_without_ending_the_wait_then_accepts_the_real_callback"),
        impl.symbol("oauth_pkce::fails_when_the_provider_sends_an_oauth_error"),
        impl.symbol("oauth_pkce::times_out_waiting_for_the_browser_and_closes_the_listener"),
        impl.symbol("oauth_pkce::cancels_and_cleans_up_when_the_callback_signal_aborts"),
        impl.symbol("oauth_pkce::reports_token_exchange_failure_after_the_callback"),
    ]
}

impl.Bind(ref.invariant("expired_only_on_auth_rejection")) {
    verified_by = [
        impl.symbol("usage::marks_401_and_403_as_expired_without_windows"),
        impl.symbol("usage::keeps_the_sign_in_on_5xx_network_errors_and_non_json_answers"),
        impl.symbol("models::marks_401_and_403_as_expired"),
        impl.symbol("models::keeps_the_previous_model_list_on_other_failures"),
        impl.symbol("refresh::marks_invalid_grant_and_missing_refresh_tokens_as_expired"),
        impl.symbol("refresh::does_not_mark_5xx_refresh_failures_as_expired"),
    ]
}

impl.Bind(ref.invariant("no_upstream_call_without_credential")) {
    verified_by = [
        impl.symbol("usage::reports_a_missing_credential_without_calling_upstream"),
        impl.symbol("models::keeps_the_previous_model_list_on_other_failures"),
    ]
    unverified = [impl.Gap {reason = "The models no-credential case checks returned models but does not count fetch calls explicitly."}]
}

impl.Bind(ref.invariant("usage_percent_within_range")) {
    verified_by = [
        impl.symbol("usage::shows_exhausted_windows_as_100_and_clamps_fractional_values"),
        impl.symbol("usage::skips_malformed_windows_without_failing_the_whole_read"),
    ]
}

impl.Bind(ref.invariant("valid_model_list_or_fallback")) {
    verified_by = [impl.symbol("models::keeps_the_previous_model_list_on_other_failures")]
}

impl.Bind(ref.invariant("mock_intercepts_only_stencil")) {
    unverified = [impl.Gap {reason = "No automated test checks the CONNECT proxy tunnel behavior; recipes exercise it through Magpie verification runs."}]
}

impl.Bind(ref.component("config_surface").operation("declare_provider")) {
    verified_by = [
        impl.symbol("config::declares_the_omp_pass_provider_with_the_14_model_fallback_snapshot"),
        impl.symbol("config::keeps_user_configured_name_npm_api_and_extra_models"),
    ]
}

impl.Bind(ref.component("config_surface").operation("load_auth")) {
    verified_by = [impl.symbol("loader::maps_oauth_access_tokens_and_api_keys_onto_the_openai_compatible_base")]
}

impl.Bind(ref.component("oauth_login").operation("create_pkce")) {
    code = [impl.symbol("pkcePair")]
    verified_by = [impl.symbol("oauth_pkce::creates_a_base64url_verifier_and_its_s256_challenge")]
}

impl.Bind(ref.component("oauth_login").operation("begin_login")) {
    code = [impl.symbol("authorizeUrlFor")]
    verified_by = [impl.symbol("oauth_pkce::starts_a_loopback_authorize_url_and_completes_the_code_exchange")]
}

impl.Bind(ref.component("oauth_login").operation("wait_callback")) {
    code = [impl.symbol("waitForCallback")]
    verified_by = [
        impl.symbol("oauth_pkce::starts_a_loopback_authorize_url_and_completes_the_code_exchange"),
        impl.symbol("oauth_pkce::rejects_a_mismatched_state_without_ending_the_wait_then_accepts_the_real_callback"),
        impl.symbol("oauth_pkce::fails_when_the_provider_sends_an_oauth_error"),
        impl.symbol("oauth_pkce::times_out_waiting_for_the_browser_and_closes_the_listener"),
        impl.symbol("oauth_pkce::cancels_and_cleans_up_when_the_callback_signal_aborts"),
    ]
}

impl.Bind(ref.component("oauth_login").operation("exchange_code")) {
    code = [impl.symbol("exchangeCode")]
    verified_by = [
        impl.symbol("oauth_pkce::starts_a_loopback_authorize_url_and_completes_the_code_exchange"),
        impl.symbol("oauth_pkce::reports_token_exchange_failure_after_the_callback"),
    ]
}

impl.Bind(ref.component("oauth_login").operation("read_userinfo")) {
    code = [impl.symbol("readUserinfo")]
    verified_by = [impl.symbol("oauth_pkce::still_signs_in_when_userinfo_is_unavailable")]
}

impl.Bind(ref.component("oauth_login").operation("assemble_auth")) {
    code = [impl.symbol("authResultFrom")]
    verified_by = [
        impl.symbol("oauth_pkce::starts_a_loopback_authorize_url_and_completes_the_code_exchange"),
        impl.symbol("oauth_pkce::still_signs_in_when_userinfo_is_unavailable"),
    ]
}

impl.Bind(ref.component("oauth_login").operation("refresh_token")) {
    code = [impl.symbol("refreshAuth")]
    verified_by = [
        impl.symbol("refresh::rotates_refresh_tokens_and_returns_a_fresh_access_token"),
        impl.symbol("refresh::keeps_the_old_refresh_token_when_the_server_does_not_rotate_it"),
        impl.symbol("refresh::marks_invalid_grant_and_missing_refresh_tokens_as_expired"),
        impl.symbol("refresh::does_not_mark_5xx_refresh_failures_as_expired"),
    ]
}

impl.Bind(ref.component("usage_card").operation("query_usage")) {
    verified_by = [
        impl.symbol("usage::maps_active_pro_plan_windows_and_identifies_the_account"),
        impl.symbol("usage::marks_401_and_403_as_expired_without_windows"),
        impl.symbol("usage::keeps_the_sign_in_on_5xx_network_errors_and_non_json_answers"),
        impl.symbol("usage::reports_a_missing_credential_without_calling_upstream"),
    ]
}

impl.Bind(ref.component("usage_card").operation("shape_usage")) {
    code = [impl.symbol("usageFromBody")]
    verified_by = [
        impl.symbol("usage::handles_zero_usage_with_null_resetsat_and_adds_the_launch_allowance_aside"),
        impl.symbol("usage::shows_exhausted_windows_as_100_and_clamps_fractional_values"),
        impl.symbol("usage::returns_no_active_pass_for_none_and_canceled_plans"),
        impl.symbol("usage::keeps_plan_and_windows_for_past_due_and_marks_it_in_the_plan_text"),
        impl.symbol("usage::skips_malformed_windows_without_failing_the_whole_read"),
    ]
}

impl.Bind(ref.component("model_catalog").operation("boot_defaults")) {
    code = [impl.symbol("bootModels")]
    verified_by = [impl.symbol("config::declares_the_omp_pass_provider_with_the_14_model_fallback_snapshot")]
}

impl.Bind(ref.component("model_catalog").operation("map_model_row")) {
    code = [impl.symbol("rowOfModel")]
    verified_by = [
        impl.symbol("models::maps_live_models_and_uses_the_oauth_token_without_an_extra_usage_call"),
        impl.symbol("config::declares_the_omp_pass_provider_with_the_14_model_fallback_snapshot"),
    ]
}

impl.Bind(ref.component("model_catalog").operation("resolve_models")) {
    code = [impl.symbol("modelsFromData")]
    verified_by = [
        impl.symbol("models::maps_live_models_and_uses_the_oauth_token_without_an_extra_usage_call"),
        impl.symbol("models::filters_an_api_key_account_to_included_models_while_the_launch_grant_is_active"),
        impl.symbol("models::keeps_all_models_for_an_api_key_once_the_launch_grant_is_inactive_or_unreadable"),
        impl.symbol("models::marks_401_and_403_as_expired"),
        impl.symbol("models::keeps_the_previous_model_list_on_other_failures"),
    ]
}

impl.Bind(ref.component("verification_harness").operation("serve_mock_boundary")) {
    code = [impl.symbol("api"), impl.symbol("allowed"), impl.symbol("defaultModels")]
    unverified = [impl.Gap {reason = "Mock behavior is exercised only through manual verification skill recipes, not repository unit tests."}]
}

impl.Bind(ref.flow("oauth_signin_flow")) {
    verified_by = [
        impl.symbol("oauth_pkce::starts_a_loopback_authorize_url_and_completes_the_code_exchange"),
        impl.symbol("oauth_pkce::rejects_a_mismatched_state_without_ending_the_wait_then_accepts_the_real_callback"),
        impl.symbol("oauth_pkce::still_signs_in_when_userinfo_is_unavailable"),
    ]
}
