/** Generated from the Python contracts. Run npm run contracts:generate; do not edit. */
export interface paths {
    "/api/v1/health": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Health
         * @description Report container liveness for CloudBase Run health checks.
         */
        get: operations["health_api_v1_health_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/session": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Session Info
         * @description Return the same-origin CSRF token together with verified session identity.
         */
        get: operations["session_info_api_v1_session_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Login
         * @description Authenticate an account and issue a signed HttpOnly session cookie.
         */
        post: operations["login_api_v1_auth_login_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/auth/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Logout
         * @description Clear the active HttpOnly session cookie.
         */
        post: operations["logout_api_v1_auth_logout_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/credits": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Credit Summary
         * @description Return the current account model-credit balance and unit costs.
         */
        get: operations["credit_summary_api_v1_credits_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/capabilities": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Capabilities
         * @description Expose configured capabilities and concrete input limits without secrets.
         */
        get: operations["capabilities_api_v1_capabilities_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/commands/{command_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Command Receipt
         * @description Recover a committed command after a transport interruption.
         */
        get: operations["command_receipt_api_v1_commands__command_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/model-api-types": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Api Types
         * @description List only adapters and exact parameters implemented by this build.
         */
        get: operations["api_types_api_v1_admin_model_api_types_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/models": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Models
         * @description Read all roles and their tests in a consistent management snapshot.
         */
        get: operations["models_api_v1_admin_models_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/models/{role}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Model
         * @description Read one role without exposing credential values or references.
         */
        get: operations["model_api_v1_admin_models__role__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/model-commands/{command_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Receipt
         * @description Recover an exact management acknowledgement after a transport interruption.
         */
        get: operations["receipt_api_v1_admin_model_commands__command_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/models/{role}/drafts": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Save
         * @description Save a complete versioned draft under its role revision.
         */
        post: operations["save_api_v1_admin_models__role__drafts_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/models/{role}/tests": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Test
         * @description Authorize and queue a bounded real model test exactly once.
         */
        post: operations["test_api_v1_admin_models__role__tests_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/model-tests/{test_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Model Test
         * @description Recover an existing test with a consistent management sequence.
         */
        get: operations["model_test_api_v1_admin_model_tests__test_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/model-tests/{test_id}/preview-retrievals": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Retry Preview
         * @description Retry reading an accepted original result without another image generation call.
         */
        post: operations["retry_preview_api_v1_admin_model_tests__test_id__preview_retrievals_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/model-activations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Activate
         * @description Atomically activate the complete set of supplied tested roles.
         */
        post: operations["activate_api_v1_admin_model_activations_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/models/{role}/deactivations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Deactivate
         * @description Stop new work through a role while keeping historical bindings available.
         */
        post: operations["deactivate_api_v1_admin_models__role__deactivations_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/model-test-fixture": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Fixture
         * @description Display the exact fixed image used for look-and-edit provider tests.
         */
        get: operations["fixture_api_v1_admin_model_test_fixture_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/admin/model-tests/{test_id}/previews/{preview_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Preview
         * @description Read only verified preview content belonging to the specified management test.
         */
        get: operations["preview_api_v1_admin_model_tests__test_id__previews__preview_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/executions/{execution_id}/events/history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Execution History
         * @description Read every original event for this execution, independently of the live window.
         */
        get: operations["execution_history_api_v1_projects__project_id__executions__execution_id__events_history_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/tasks/{task_id}/events/history": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Task History
         * @description Read an owned task's original journal without opening its collaboration scope.
         */
        get: operations["task_history_api_v1_projects__project_id__tasks__task_id__events_history_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Project Events */
        get: operations["project_events_api_v1_projects__project_id__events_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/model-settings/events": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** Model Events */
        get: operations["model_events_api_v1_model_settings_events_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * List Projects
         * @description Read a stable project page with an opaque exclusive cursor.
         */
        get: operations["list_projects_api_v1_projects_get"];
        put?: never;
        /**
         * Create Project
         * @description Create a product workspace and its permanent conversation identity.
         */
        post: operations["create_project_api_v1_projects_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        /**
         * Update Project
         * @description Rename, archive, or restore an existing project under CAS.
         */
        patch: operations["update_project_api_v1_projects__project_id__patch"];
        trace?: never;
    };
    "/api/v1/projects/{project_id}/snapshot": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Snapshot
         * @description Read project facts and the global event watermark in one transaction.
         */
        get: operations["snapshot_api_v1_projects__project_id__snapshot_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/product-revisions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Revise Product
         * @description Save a sourced, immutable product revision.
         */
        post: operations["revise_product_api_v1_projects__project_id__product_revisions_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/setup": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Save Setup
         * @description Save the project's user-confirmed defaults under setup revision control.
         */
        put: operations["save_setup_api_v1_projects__project_id__setup_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/messages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Messages
         * @description Read an ordered page of formal project messages.
         */
        get: operations["messages_api_v1_projects__project_id__messages_get"];
        put?: never;
        /**
         * Send Message
         * @description Persist a user message and root execution before waking the owner.
         */
        post: operations["send_message_api_v1_projects__project_id__messages_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/tasks/{task_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Task Detail
         * @description Read project-scoped temporary agent work and public SDK activity.
         */
        get: operations["task_detail_api_v1_projects__project_id__tasks__task_id__get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/tasks/{task_id}/controls": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Control Task
         * @description Append or interrupt only the exact observed child Run using host authority.
         */
        post: operations["control_task_api_v1_projects__project_id__tasks__task_id__controls_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/surfaces/{surface_id}/actions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Submit Surface Action
         * @description Persist the action and wake the owner after the database commits.
         */
        post: operations["submit_surface_action_api_v1_projects__project_id__surfaces__surface_id__actions_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/executions/{execution_id}/cancellations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Cancel Execution
         * @description Request cancellation of the main run and its owned child runs.
         */
        post: operations["cancel_execution_api_v1_projects__project_id__executions__execution_id__cancellations_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/executions/{execution_id}/resumptions": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Resume Execution
         * @description Explicitly continue blocked pre-acceptance work using its original binding.
         */
        post: operations["resume_execution_api_v1_projects__project_id__executions__execution_id__resumptions_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/uploads": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Upload
         * @description Validate actual image bytes and install original and normalized versions.
         */
        post: operations["upload_api_v1_projects__project_id__uploads_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/asset-versions/{version_id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Image Content
         * @description Return project-scoped verified bytes without accepting host filesystem paths.
         */
        get: operations["image_content_api_v1_projects__project_id__asset_versions__version_id__content_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/asset-versions/{version_id}/annotations": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Save Annotations
         * @description Persist modification notes bound to an immutable image version.
         */
        post: operations["save_annotations_api_v1_projects__project_id__asset_versions__version_id__annotations_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/assets/{asset_id}/selection": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Select Asset
         * @description Adopt one exact version under selection revision control.
         */
        put: operations["select_asset_api_v1_projects__project_id__assets__asset_id__selection_put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/exports": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Create Export
         * @description Freeze explicitly requested images into a verified download archive.
         */
        post: operations["create_export_api_v1_projects__project_id__exports_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/exports/{export_id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Export Content
         * @description Download an immutable archive with a safe generated filename.
         */
        get: operations["export_content_api_v1_projects__project_id__exports__export_id__content_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/deliveries/{delivery_id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        /**
         * Save Delivery
         * @description Persist an editable portfolio using a revision and retry-safe command.
         */
        put: operations["save_delivery_api_v1_projects__project_id__deliveries__delivery_id__put"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/deliveries/{delivery_id}/artworks/{artwork_id}/content": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * Artwork Content
         * @description Render the saved composition with the same renderer as its preview.
         */
        get: operations["artwork_content_api_v1_projects__project_id__deliveries__delivery_id__artworks__artwork_id__content_get"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/v1/projects/{project_id}/deliveries/{delivery_id}/artworks/{artwork_id}/previews": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * Artwork Preview
         * @description Render a project-owned local draft without mutating saved artwork.
         */
        post: operations["artwork_preview_api_v1_projects__project_id__deliveries__delivery_id__artworks__artwork_id__previews_post"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /**
         * A2UISurface
         * @description Persist the originating execution, revisions, and confirmed user input.
         */
        A2UISurface: {
            /**
             * Catalog Id
             * @default pleiad.canvas.clarification.v1
             * @constant
             */
            catalog_id: "pleiad.canvas.clarification.v1";
            title: components["schemas"]["DisplayText"];
            root_id: components["schemas"]["Identifier"];
            /** Components */
            components: components["schemas"]["Component"][];
            data_model?: components["schemas"]["JsonMap"];
            surface_id: components["schemas"]["Identifier"];
            project_id: components["schemas"]["Identifier"];
            execution_id: components["schemas"]["Identifier"];
            /**
             * Revision
             * @default 1
             */
            revision: number;
            /** @default open */
            state: components["schemas"]["SurfaceState"];
            submitted_values?: components["schemas"]["JsonMap"] | null;
            submitted_message_id?: components["schemas"]["Identifier"] | null;
            /** Created At */
            created_at?: string;
        };
        /** @enum {string} */
        ActionId: "submit_clarification" | "use_defaults" | "dismiss";
        /**
         * ActivateModels
         * @description Activate selected tested roles in one transaction.
         */
        ActivateModels: {
            command_id: components["schemas"]["Identifier"];
            /** Roles */
            roles: components["schemas"]["ActivateRole"][];
        };
        /**
         * ActivateRole
         * @description Identify one role and the exact tested configuration to activate.
         */
        ActivateRole: {
            role: components["schemas"]["ModelRole"];
            /** Expected Revision */
            expected_revision: number;
            configuration_id: components["schemas"]["Identifier"];
            /** Test Ids */
            test_ids: components["schemas"]["Identifier"][];
        };
        /**
         * AgentTask
         * @description Project one collaborative Work while retaining its member and Session identities.
         */
        AgentTask: {
            /**
             * Role
             * @default text
             * @enum {string}
             */
            role: "text" | "vision";
            /** Task Id */
            task_id: string;
            /** Project Id */
            project_id: string;
            /** Execution Id */
            execution_id: string;
            title: components["schemas"]["NonBlank"];
            /** Instructions */
            instructions: string;
            /** Image Version Ids */
            image_version_ids?: string[];
            /**
             * State
             * @default accepted
             * @enum {string}
             */
            state: "accepted" | "running" | "paused" | "stopping" | "succeeded" | "failed" | "cancelled" | "blocked";
            /** Scope Id */
            scope_id?: string | null;
            /** Member Id */
            member_id?: string | null;
            /** Session Id */
            session_id?: string | null;
            /**
             * Revision
             * @default 1
             */
            revision: number;
            /** Run Id */
            run_id?: string | null;
            /** Output */
            output?: string | null;
            /** Reason */
            reason?: string | null;
            /** Created At */
            created_at?: string;
        };
        /**
         * AnnotationReference
         * @description Select the exact saved annotation revision included in a message.
         */
        AnnotationReference: {
            asset_version_id: components["schemas"]["Identifier"];
            /** Revision */
            revision: number;
        };
        /**
         * AnnotationSet
         * @description Persist the current modification draft for one exact image version.
         */
        AnnotationSet: {
            /** Annotation Set Id */
            annotation_set_id: string;
            /** Project Id */
            project_id: string;
            /** Asset Version Id */
            asset_version_id: string;
            /** Revision */
            revision: number;
            /** Notes */
            notes: components["schemas"]["ImageNote"][];
        };
        /**
         * Artwork
         * @description Bind one deliverable purpose to an exact background and editable copy.
         */
        Artwork: {
            artwork_id: components["schemas"]["Identifier"];
            title: components["schemas"]["NonBlank"];
            asset_version_id: components["schemas"]["Identifier"];
            /** Layers */
            layers?: components["schemas"]["TextLayer"][];
        };
        /** @enum {string} */
        AspectRatio: "1:1" | "4:5" | "3:4" | "2:3" | "9:16" | "4:3" | "3:2" | "16:9";
        /**
         * AssetSelection
         * @description Identify the exact adopted version of a project image.
         */
        AssetSelection: {
            /** Selection Id */
            selection_id: string;
            /** Project Id */
            project_id: string;
            /** Asset Id */
            asset_id: string;
            /** Asset Version Id */
            asset_version_id: string;
            /** Revision */
            revision: number;
        };
        /**
         * AssetSlotPicker
         * @description Select exact image versions with a declared reference role.
         */
        AssetSlotPicker: {
            id: components["schemas"]["Identifier"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "AssetSlotPicker";
            label: components["schemas"]["DisplayText"];
            description?: components["schemas"]["DisplayText"] | null;
            referenceKind: components["schemas"]["ReferenceSlot"];
            /**
             * Maxfiles
             * @default 2
             */
            maxFiles: number;
            bind: components["schemas"]["Binding"];
        };
        /**
         * AssetVersion
         * @description Identify immutable original or orientation-normalized image content.
         */
        AssetVersion: {
            /** Asset Version Id */
            asset_version_id: string;
            /** Asset Id */
            asset_id: string;
            /** Project Id */
            project_id: string;
            /** Parent Version Id */
            parent_version_id: string | null;
            /** Content Hash */
            content_hash: string;
            mime: components["schemas"]["ImageMime"];
            /** Width */
            width: number;
            /** Height */
            height: number;
            /**
             * Role
             * @enum {string}
             */
            role: "reference" | "normalized_reference" | "generated" | "preview";
            reference_kind?: components["schemas"]["ReferenceKind"] | null;
            /**
             * Availability
             * @default ready
             * @enum {string}
             */
            availability: "ready" | "unavailable";
            provenance: components["schemas"]["JsonMap"];
            /** Created At */
            created_at?: string;
        };
        /**
         * AssistantMessage
         * @description Represent one complete Assistant response and its Tool declarations.
         */
        AssistantMessage: {
            /** Message Id */
            message_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            role: "assistant";
            /** Content */
            content?: string | null;
            /**
             * Tool Calls
             * @default []
             */
            tool_calls: components["schemas"]["ToolCall"][];
            /** Refusal */
            refusal?: string | null;
        };
        /**
         * AuthPermissions
         * @description Explicit capability flags derived from the signed-in role.
         */
        AuthPermissions: {
            /** Can Create */
            can_create: boolean;
            /** Can Edit */
            can_edit: boolean;
            /** Can Export */
            can_export: boolean;
            /** Can View Models */
            can_view_models: boolean;
            /** Can Manage Models */
            can_manage_models: boolean;
        };
        /**
         * AuthUser
         * @description Public identity returned to the workspace after cookie verification.
         */
        AuthUser: {
            /** Username */
            username: string;
            /** Display Name */
            display_name: string;
            /**
             * Role
             * @enum {string}
             */
            role: "admin" | "guest";
            /** Role Title */
            role_title: string;
            permissions: components["schemas"]["AuthPermissions"];
            credits: components["schemas"]["CreditSummary"];
        };
        Binding: string;
        /** Body_upload_api_v1_projects__project_id__uploads_post */
        Body_upload_api_v1_projects__project_id__uploads_post: {
            /** File */
            file: string;
            command_id: components["schemas"]["Identifier"];
            /**
             * Role
             * @constant
             */
            role: "reference";
            /** @default general */
            reference_kind: components["schemas"]["ReferenceKind"];
        };
        /**
         * Button
         * @description Expose only supported user actions.
         */
        Button: {
            id: components["schemas"]["Identifier"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "Button";
            label: components["schemas"]["DisplayText"];
            /**
             * Variant
             * @enum {string}
             */
            variant: "primary" | "secondary" | "ghost";
            actionId: components["schemas"]["ActionId"];
        };
        /** @enum {string} */
        CheckName: "conversation" | "tool_calling" | "image_input" | "image_generate" | "reference_edit";
        /**
         * ChoiceOption
         * @description Give a choice a stable submitted value and a readable label.
         */
        ChoiceOption: {
            value: components["schemas"]["OptionValue"];
            label: components["schemas"]["DisplayText"];
            description?: components["schemas"]["DisplayText"] | null;
            /**
             * Recommended
             * @default false
             */
            recommended: boolean;
        };
        /**
         * ChoicePicker
         * @description Select one or several options at a declared model path.
         */
        ChoicePicker: {
            id: components["schemas"]["Identifier"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "ChoicePicker";
            label: components["schemas"]["DisplayText"];
            description?: components["schemas"]["DisplayText"] | null;
            /**
             * Selectionmode
             * @enum {string}
             */
            selectionMode: "single" | "multiple";
            bind: components["schemas"]["Binding"];
            /**
             * Required
             * @default false
             */
            required: boolean;
            /**
             * Allowcustom
             * @default false
             */
            allowCustom: boolean;
            customPlaceholder?: components["schemas"]["DisplayText"] | null;
            /** Options */
            options: components["schemas"]["ChoiceOption"][];
        };
        /**
         * Column
         * @description Stack children vertically.
         */
        Column: {
            id: components["schemas"]["Identifier"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "Column";
            /** Children */
            children: components["schemas"]["Identifier"][];
            /**
             * Gap
             * @default md
             * @enum {string}
             */
            gap: "sm" | "md";
        };
        /**
         * Command
         * @description Carry a stable identity across transport retries.
         */
        Command: {
            command_id: components["schemas"]["Identifier"];
        };
        /**
         * CompactionContextBlock
         * @description Identify one block by its position in the original ordered ContextView.
         */
        CompactionContextBlock: {
            /** Index */
            index: number;
            /** Kind */
            kind: string;
            /** Origin */
            origin: string;
        };
        /**
         * CompactionStep
         * @description Identify a historical Step using its Session sequence and original Run.
         */
        CompactionStep: {
            /** Step Id */
            step_id: string;
            /** Run Id */
            run_id: string;
            /** Sequence */
            sequence: number;
        };
        /** @enum {string} */
        CompactionStrategy: "history_trim" | "rolling_summary" | "tool_result_reference" | "context_block_trim";
        /**
         * CompactionSummary
         * @description Expose real summary boundaries without claiming unknown prior coverage.
         *
         *     The cursor is a high-water mark, not a contiguous coverage interval.
         *     Only added_steps describes exact coverage established by this attempt.
         */
        CompactionSummary: {
            /**
             * Operation
             * @enum {string}
             */
            operation: "created" | "updated" | "reused";
            /** Previous Through Sequence */
            previous_through_sequence?: number | null;
            /** Through Sequence */
            through_sequence: number;
            /** Added Steps */
            added_steps: components["schemas"]["CompactionStep"][];
        };
        /**
         * CompactionTokens
         * @description Describe the measured request input, including unresolved image costs.
         */
        CompactionTokens: {
            /** Input Tokens */
            input_tokens: number;
            /** Estimated */
            estimated: boolean;
            /** Image Tokens */
            image_tokens?: number | null;
            /** Unestimated Images */
            unestimated_images: number;
        };
        /** @enum {string} */
        CompactionTrigger: "compact_at_reached" | "context_window_exceeded";
        Component: components["schemas"]["Column"] | components["schemas"]["Row"] | components["schemas"]["Text"] | components["schemas"]["Divider"] | components["schemas"]["ChoicePicker"] | components["schemas"]["TextField"] | components["schemas"]["Toggle"] | components["schemas"]["AssetSlotPicker"] | components["schemas"]["Button"];
        /**
         * ContextCompactionCancelledEvent
         * @description Report interrupted work before propagating owner or deadline cancellation.
         */
        ContextCompactionCancelledEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "context.compaction.cancelled";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Compaction Id */
            compaction_id: string;
            /** Parent Run Id */
            parent_run_id?: string | null;
            /** Trigger Reasons */
            trigger_reasons: components["schemas"]["CompactionTrigger"][];
            /** Compact At */
            compact_at: number;
            /** Available Tokens */
            available_tokens: number;
            before: components["schemas"]["CompactionTokens"];
            /** Duration Ms */
            duration_ms: number;
            /** Strategies Attempted */
            strategies_attempted: components["schemas"]["CompactionStrategy"][];
            /** Strategies Completed */
            strategies_completed: components["schemas"]["CompactionStrategy"][];
        };
        /**
         * ContextCompactionCompletedEvent
         * @description Describe the final request view after successful compaction.
         */
        ContextCompactionCompletedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "context.compaction.completed";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Compaction Id */
            compaction_id: string;
            /** Parent Run Id */
            parent_run_id?: string | null;
            /** Trigger Reasons */
            trigger_reasons: components["schemas"]["CompactionTrigger"][];
            /** Compact At */
            compact_at: number;
            /** Available Tokens */
            available_tokens: number;
            before: components["schemas"]["CompactionTokens"];
            /** Duration Ms */
            duration_ms: number;
            /** Strategies Attempted */
            strategies_attempted: components["schemas"]["CompactionStrategy"][];
            /** Strategies Completed */
            strategies_completed: components["schemas"]["CompactionStrategy"][];
            after: components["schemas"]["CompactionTokens"];
            summary: components["schemas"]["CompactionSummary"] | null;
            /** Retained Steps */
            retained_steps: components["schemas"]["CompactionStep"][];
            /** Omitted Steps */
            omitted_steps: components["schemas"]["CompactionStep"][];
            /** Retained Context Blocks */
            retained_context_blocks: components["schemas"]["CompactionContextBlock"][];
            /** Removed Context Blocks */
            removed_context_blocks: components["schemas"]["CompactionContextBlock"][];
            /** Replaced Tool Result Ids */
            replaced_tool_result_ids: string[];
        };
        /**
         * ContextCompactionFailedEvent
         * @description Report a failed attempt without inventing a final compacted request.
         */
        ContextCompactionFailedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "context.compaction.failed";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Compaction Id */
            compaction_id: string;
            /** Parent Run Id */
            parent_run_id?: string | null;
            /** Trigger Reasons */
            trigger_reasons: components["schemas"]["CompactionTrigger"][];
            /** Compact At */
            compact_at: number;
            /** Available Tokens */
            available_tokens: number;
            before: components["schemas"]["CompactionTokens"];
            /** Duration Ms */
            duration_ms: number;
            /** Strategies Attempted */
            strategies_attempted: components["schemas"]["CompactionStrategy"][];
            /** Strategies Completed */
            strategies_completed: components["schemas"]["CompactionStrategy"][];
            /** Error Code */
            error_code: string;
            /** Error Message */
            error_message: string;
        };
        /**
         * ContextCompactionStartedEvent
         * @description Report admission immediately before actual compaction work begins.
         */
        ContextCompactionStartedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "context.compaction.started";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Compaction Id */
            compaction_id: string;
            /** Parent Run Id */
            parent_run_id?: string | null;
            /** Trigger Reasons */
            trigger_reasons: components["schemas"]["CompactionTrigger"][];
            /** Compact At */
            compact_at: number;
            /** Available Tokens */
            available_tokens: number;
            before: components["schemas"]["CompactionTokens"];
        };
        /**
         * ControlTask
         * @description Target the exact observed Work/Run without granting permission to start another.
         */
        ControlTask: {
            command_id: components["schemas"]["Identifier"];
            /**
             * Action
             * @enum {string}
             */
            action: "followup" | "interrupt";
            expected_run_id: components["schemas"]["Identifier"];
            /**
             * Text
             * @default
             */
            text: string;
        };
        /**
         * CreateExport
         * @description Request exact images and completed copy from one conversation turn.
         */
        CreateExport: {
            command_id: components["schemas"]["Identifier"];
            /** Asset Version Ids */
            asset_version_ids?: components["schemas"]["Identifier"][];
            delivery_id?: components["schemas"]["Identifier"] | null;
            /** Task Ids */
            task_ids?: components["schemas"]["Identifier"][];
            execution_id?: components["schemas"]["Identifier"] | null;
        };
        /**
         * CreateProject
         * @description Create a named product workspace.
         */
        CreateProject: {
            command_id: components["schemas"]["Identifier"];
            title: components["schemas"]["NonBlank"];
        };
        /**
         * CredentialChange
         * @description Express an explicit update to a draft's credential reference.
         */
        CredentialChange: {
            /**
             * Operation
             * @enum {string}
             */
            operation: "keep" | "replace" | "clear";
            /** Api Key */
            api_key?: string | null;
        };
        /**
         * CreditSummary
         * @description Expose the current account budget without leaking ledger entries.
         */
        CreditSummary: {
            /** Unlimited */
            unlimited: boolean;
            /** Total */
            total?: number | null;
            /** Used */
            used: number;
            /** Remaining */
            remaining?: number | null;
            /** Cost Turn */
            cost_turn: number;
            /** Cost Image */
            cost_image: number;
        };
        /**
         * DeactivateModel
         * @description Stop admitting new work through a role while retaining existing bindings.
         */
        DeactivateModel: {
            command_id: components["schemas"]["Identifier"];
            /** Expected Revision */
            expected_revision: number;
        };
        /**
         * Delivery
         * @description Persist the coordinator's consolidated editable portfolio for one turn.
         */
        Delivery: {
            delivery_id: components["schemas"]["Identifier"];
            /** Project Id */
            project_id: string;
            execution_id: components["schemas"]["Identifier"];
            title: components["schemas"]["NonBlank"];
            /**
             * Revision
             * @default 1
             */
            revision: number;
            /** Publication Format */
            publication_format?: "plain" | null;
            /**
             * Publication Text
             * @default
             */
            publication_text: string;
            /** Artworks */
            artworks?: components["schemas"]["Artwork"][];
            /**
             * Edited By User
             * @default false
             */
            edited_by_user: boolean;
            /** Created At */
            created_at?: string;
        };
        DisplayText: string;
        /**
         * Divider
         * @description Separate groups within a surface.
         */
        Divider: {
            id: components["schemas"]["Identifier"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "Divider";
        };
        /**
         * ErrorDetail
         * @description Expose stable failure codes and safe context without provider secrets.
         */
        ErrorDetail: {
            /** Code */
            code: string;
            /** Message */
            message: string;
            details?: components["schemas"]["JsonMap"];
            /** Request Id */
            request_id: string;
        };
        /**
         * ErrorResponse
         * @description Describe the error payload returned by handled request failures.
         */
        ErrorResponse: {
            error: components["schemas"]["ErrorDetail"];
        };
        /**
         * Execution
         * @description Own a durable conversation invocation with frozen product input.
         */
        Execution: {
            /** Execution Id */
            execution_id: string;
            /** Project Id */
            project_id: string;
            /**
             * Kind
             * @default conversation
             * @constant
             */
            kind: "conversation";
            /** @default queued */
            state: components["schemas"]["ExecutionState"];
            /**
             * Revision
             * @default 1
             */
            revision: number;
            /** Message Id */
            message_id: string;
            input_snapshot: components["schemas"]["JsonMap"];
            /** Invocation Id */
            invocation_id: string;
            /** Run Id */
            run_id?: string | null;
            /** Reason */
            reason?: string | null;
            usage?: components["schemas"]["JsonMap"] | null;
            /** Model Configuration Id */
            model_configuration_id?: string | null;
            /** Model Binding Fingerprint */
            model_binding_fingerprint?: string | null;
            /** Vision Configuration Id */
            vision_configuration_id?: string | null;
            /** Vision Binding Fingerprint */
            vision_binding_fingerprint?: string | null;
            /** Image Configuration Id */
            image_configuration_id?: string | null;
            /** Image Binding Fingerprint */
            image_binding_fingerprint?: string | null;
            /** Started At */
            started_at?: string | null;
            /** Finished At */
            finished_at?: string | null;
            /** Created At */
            created_at?: string;
        };
        /** @enum {string} */
        ExecutionState: "queued" | "running" | "waiting_input" | "waiting_children" | "blocked" | "cancelling" | "succeeded" | "partial" | "failed" | "cancelled";
        /**
         * Fact
         * @description Keep a user-confirmed product claim together with its source.
         */
        Fact: {
            name: components["schemas"]["NonBlank"];
            /** Value */
            value: string;
            /** Source */
            source: string;
        };
        /**
         * HandoffCompletedEvent
         * @description Report completion of an in-Run Agent handoff.
         */
        HandoffCompletedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "handoff.completed";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Source Agent */
            source_agent: string;
            /** Target Agent */
            target_agent: string;
            /** Call Id */
            call_id: string;
            /** Transition Id */
            transition_id: string;
        };
        /**
         * HandoffStartedEvent
         * @description Report the start of an in-Run Agent handoff.
         */
        HandoffStartedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "handoff.started";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Source Agent */
            source_agent: string;
            /** Target Agent */
            target_agent: string;
            /** Call Id */
            call_id: string;
        };
        /**
         * HealthResponse
         * @description Lightweight liveness response for CloudBase container health probes.
         */
        HealthResponse: {
            /**
             * Status
             * @constant
             */
            status: "ok";
        };
        Identifier: string;
        /**
         * ImageBlock
         * @description Carry a stable image reference in an ordered user message.
         */
        ImageBlock: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "image";
            image: components["schemas"]["ImageReference"];
        };
        /** @enum {string} */
        ImageMime: "image/png" | "image/jpeg" | "image/webp";
        /**
         * ImageModelOptions
         * @description Implemented image options; omitted options retain provider defaults.
         */
        ImageModelOptions: {
            /** Size */
            size?: string;
            /**
             * Quality
             * @enum {string}
             */
            quality?: "auto" | "low" | "medium" | "high";
            /** Watermark */
            watermark?: boolean;
            /** Max Images Per Execution */
            max_images_per_execution?: number;
        };
        /**
         * ImageNote
         * @description Bind a modification request to normalized image coordinates.
         */
        ImageNote: {
            note_id: components["schemas"]["Identifier"];
            /**
             * Kind
             * @enum {string}
             */
            kind: "point" | "rectangle";
            /** X */
            x: number;
            /** Y */
            y: number;
            /** Width */
            width?: number | null;
            /** Height */
            height?: number | null;
            /** Text */
            text: string;
        };
        /**
         * ImageReference
         * @description Identify immutable host-owned image content without storing transport data.
         */
        ImageReference: {
            /** Reference */
            reference: string;
            /** Sha256 */
            sha256: string;
            /**
             * Mime
             * @enum {string}
             */
            mime: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
            /** Width */
            width: number;
            /** Height */
            height: number;
        };
        JsonMap: {
            [key: string]: components["schemas"]["JsonValue"];
        };
        JsonValue: unknown;
        /**
         * LoginRequest
         * @description Credentials submitted from the landing-page login modal.
         */
        LoginRequest: {
            /** Username */
            username: string;
            /** Password */
            password: string;
        };
        /**
         * LoginResponse
         * @description Successful sign-in envelope accompanied by an HttpOnly session cookie.
         */
        LoginResponse: {
            /** Authenticated */
            authenticated: boolean;
            user: components["schemas"]["AuthUser"];
        };
        /**
         * LogoutResponse
         * @description Sign-out confirmation after clearing the HttpOnly session cookie.
         */
        LogoutResponse: {
            /** Authenticated */
            authenticated: boolean;
        };
        /**
         * Message
         * @description Keep formal chat order independent of product event order.
         */
        Message: {
            /** Message Id */
            message_id: string;
            /** Project Id */
            project_id: string;
            /** Chat Sequence */
            chat_sequence: number;
            /**
             * Role
             * @enum {string}
             */
            role: "user" | "assistant";
            /** Text */
            text: string;
            /** Attachment Version Ids */
            attachment_version_ids: string[];
            /** Execution Id */
            execution_id: string;
            /** Referenced Task Ids */
            referenced_task_ids?: string[];
            /** Annotation References */
            annotation_references?: components["schemas"]["AnnotationSet"][];
            a2ui_submission?: components["schemas"]["SurfaceSubmission"] | null;
            /** Created At */
            created_at?: string;
        };
        /**
         * MessageAbortedEvent
         * @description Tell consumers that an incomplete streamed message has terminated.
         */
        MessageAbortedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "message.aborted";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Message Id */
            message_id: string;
            /**
             * Reason
             * @enum {string}
             */
            reason: "failed" | "cancelled" | "timed_out";
        };
        /**
         * MessageCompletedEvent
         * @description Carry the final accepted snapshot of one message.
         */
        MessageCompletedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "message.completed";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Message */
            message: components["schemas"]["SystemMessage"] | components["schemas"]["UserMessage"] | components["schemas"]["AssistantMessage"] | components["schemas"]["ToolMessage"];
        };
        /**
         * MessageRefusalDeltaEvent
         * @description Carry one Provider refusal fragment.
         */
        MessageRefusalDeltaEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "message.refusal.delta";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Message Id */
            message_id: string;
            /** Delta */
            delta: string;
        };
        /**
         * MessageStartedEvent
         * @description Declare a message whose streamed content is beginning.
         */
        MessageStartedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "message.started";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Message Id */
            message_id: string;
            /**
             * Role
             * @enum {string}
             */
            role: "system" | "user" | "assistant" | "tool";
        };
        /**
         * MessageTextDeltaEvent
         * @description Carry one actual Assistant text fragment.
         */
        MessageTextDeltaEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "message.text.delta";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Message Id */
            message_id: string;
            /** Delta */
            delta: string;
        };
        /**
         * MessageToolCallDeltaEvent
         * @description Carry one fragment of a Tool call declared by an Assistant.
         */
        MessageToolCallDeltaEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "message.tool_call.delta";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Message Id */
            message_id: string;
            /** Index */
            index: number;
            /** Id */
            id?: string | null;
            /** Name */
            name?: string | null;
            /**
             * Arguments Delta
             * @default
             */
            arguments_delta: string;
        };
        /**
         * ModelApiType
         * @description Describe one supported provider adapter and its implemented operations.
         */
        ModelApiType: {
            api_type: components["schemas"]["ModelApiTypeName"];
            /** Label */
            label: string;
            /** Roles */
            roles: components["schemas"]["ModelRole"][];
            /** Parameters */
            parameters: string[];
            /** Operations */
            operations: string[];
        };
        /** @enum {string} */
        ModelApiTypeName: "openai_chat_completions" | "openai_images" | "volcengine_chat" | "volcengine_images";
        /**
         * ModelApiTypes
         * @description List supported adapters and the fixed capability-test image.
         */
        ModelApiTypes: {
            /** Items */
            items: components["schemas"]["ModelApiType"][];
            /** Fixture Url */
            fixture_url: string;
        };
        /**
         * ModelCheckResult
         * @description Report one explicitly requested capability check.
         */
        ModelCheckResult: {
            name: components["schemas"]["CheckName"];
            /**
             * State
             * @enum {string}
             */
            state: "not_tested" | "passed";
        };
        /**
         * ModelCompletedEvent
         * @description Report completion metadata for one real model attempt.
         */
        ModelCompletedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "model.completed";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Model */
            model: string;
            /** Provider */
            provider: string;
            /** Finish Reason */
            finish_reason: string;
            /** Input Tokens */
            input_tokens?: number | null;
            /** Output Tokens */
            output_tokens?: number | null;
        };
        /**
         * ModelConfigurationView
         * @description Expose a saved binding without its credential value or storage reference.
         */
        ModelConfigurationView: {
            /** Configuration Id */
            configuration_id: string;
            role: components["schemas"]["ModelRole"];
            /** Configuration Number */
            configuration_number: number;
            api_type: components["schemas"]["ModelApiTypeName"];
            /** Base Url */
            base_url: string;
            /** Model Name */
            model_name: string;
            /** Timeout Seconds */
            timeout_seconds: number;
            text_options: components["schemas"]["TextModelOptions"] | null;
            image_options: components["schemas"]["ImageModelOptions"] | null;
            /** Api Key Set */
            api_key_set: boolean;
            /** Binding Fingerprint */
            binding_fingerprint: string;
            /** Created At */
            created_at: string;
        };
        /**
         * ModelFailedEvent
         * @description Report failure of one real model attempt.
         */
        ModelFailedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "model.failed";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Model */
            model: string;
            /** Provider */
            provider: string;
            /** Error Code */
            error_code: string;
        };
        /**
         * ModelReceipt
         * @description Acknowledge durable management effects independently of project events.
         */
        ModelReceipt: {
            /** Command Id */
            command_id: string;
            /**
             * Duplicate
             * @default false
             */
            duplicate: boolean;
            /** Configuration Sequence */
            configuration_sequence: number;
            result: components["schemas"]["JsonMap"];
        };
        /** @enum {string} */
        ModelRole: "text" | "vision" | "image";
        /**
         * ModelRoleSnapshot
         * @description Read one role's draft, active binding, and recent evidence atomically.
         */
        ModelRoleSnapshot: {
            role: components["schemas"]["ModelRole"];
            /** Revision */
            revision: number;
            draft: components["schemas"]["ModelConfigurationView"] | null;
            active: components["schemas"]["ModelConfigurationView"] | null;
            /** Tests */
            tests: components["schemas"]["ModelTestView"][];
        };
        /**
         * ModelSettingsSnapshot
         * @description Read selected model roles and their shared configuration watermark.
         */
        ModelSettingsSnapshot: {
            /** Configuration Sequence */
            configuration_sequence: number;
            /** Roles */
            roles: components["schemas"]["ModelRoleSnapshot"][];
        };
        /**
         * ModelStartedEvent
         * @description Report the start of one real model attempt.
         */
        ModelStartedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "model.started";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
            /** Model */
            model: string;
            /** Provider */
            provider: string;
            /** Message Count */
            message_count: number;
        };
        /**
         * ModelStepCompletedEvent
         * @description Report durable acceptance of a complete Session ModelStep.
         */
        ModelStepCompletedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "step.completed";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
        };
        /**
         * ModelStepStartedEvent
         * @description Report creation of an active Session ModelStep.
         */
        ModelStepStartedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "step.started";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
            /** Step Id */
            step_id: string;
        };
        /**
         * ModelTestError
         * @description Expose safe diagnostics without credentials or signed image URLs.
         */
        ModelTestError: {
            /** Code */
            code: string;
            /** Message */
            message: string;
            /** Provider Request Id */
            provider_request_id?: string | null;
        };
        /**
         * ModelTestSnapshot
         * @description Read one test together with the watermark for that exact read snapshot.
         */
        ModelTestSnapshot: {
            /** Test Id */
            test_id: string;
            role: components["schemas"]["ModelRole"];
            /** Configuration Id */
            configuration_id: string;
            /** Binding Fingerprint */
            binding_fingerprint: string;
            /** Adapter Version */
            adapter_version: number;
            /**
             * State
             * @enum {string}
             */
            state: "queued" | "running" | "retrying_preview" | "passed" | "failed" | "unknown";
            /** Checks */
            checks: components["schemas"]["ModelCheckResult"][];
            /** Max Provider Calls */
            max_provider_calls: number;
            /** Provider Calls */
            provider_calls: number;
            /** Preview Ids */
            preview_ids: string[];
            error: components["schemas"]["ModelTestError"] | null;
            /** Can Retry Preview */
            can_retry_preview: boolean;
            /** Created At */
            created_at: string;
            /** Completed At */
            completed_at?: string | null;
            /** Source Test Id */
            source_test_id?: string | null;
            /** Source Configuration Id */
            source_configuration_id?: string | null;
            /** Migration */
            migration?: "verified_legacy_vision" | null;
            /** Configuration Sequence */
            configuration_sequence: number;
        };
        /**
         * ModelTestView
         * @description Expose durable capability evidence while excluding provider recovery secrets.
         */
        ModelTestView: {
            /** Test Id */
            test_id: string;
            role: components["schemas"]["ModelRole"];
            /** Configuration Id */
            configuration_id: string;
            /** Binding Fingerprint */
            binding_fingerprint: string;
            /** Adapter Version */
            adapter_version: number;
            /**
             * State
             * @enum {string}
             */
            state: "queued" | "running" | "retrying_preview" | "passed" | "failed" | "unknown";
            /** Checks */
            checks: components["schemas"]["ModelCheckResult"][];
            /** Max Provider Calls */
            max_provider_calls: number;
            /** Provider Calls */
            provider_calls: number;
            /** Preview Ids */
            preview_ids: string[];
            error: components["schemas"]["ModelTestError"] | null;
            /** Can Retry Preview */
            can_retry_preview: boolean;
            /** Created At */
            created_at: string;
            /** Completed At */
            completed_at?: string | null;
            /** Source Test Id */
            source_test_id?: string | null;
            /** Source Configuration Id */
            source_configuration_id?: string | null;
            /** Migration */
            migration?: "verified_legacy_vision" | null;
        };
        NonBlank: string;
        OptionValue: string;
        /** @enum {string} */
        PersonMode: "none" | "hands_only" | "body_without_face" | "model_with_face";
        /**
         * PreviewArtwork
         * @description Render a validated local editing draft without persisting it.
         */
        PreviewArtwork: {
            artwork: components["schemas"]["Artwork"];
        };
        /**
         * ProductRevision
         * @description Freeze explicitly supplied facts and exact reference versions.
         */
        ProductRevision: {
            /** Product Revision Id */
            product_revision_id: string;
            /** Project Id */
            project_id: string;
            /** Revision Number */
            revision_number: number;
            /** Facts */
            facts: components["schemas"]["Fact"][];
            /** References */
            references: string[];
            /**
             * Created By
             * @default user
             * @constant
             */
            created_by: "user";
            /** Created At */
            created_at?: string;
        };
        /**
         * Project
         * @description Own a single product context and permanent main Session.
         */
        Project: {
            /** Project Id */
            project_id: string;
            /** Title */
            title: string;
            /**
             * Revision
             * @default 1
             */
            revision: number;
            /** Main Session Id */
            main_session_id: string;
            /**
             * Chat Sequence
             * @default 0
             */
            chat_sequence: number;
            /** Archived At */
            archived_at?: string | null;
            /** Created At */
            created_at?: string;
        };
        /**
         * ProjectSetup
         * @description Version the project's durable user-confirmed creative defaults.
         */
        ProjectSetup: {
            /** Product Reference Ids */
            product_reference_ids?: components["schemas"]["Identifier"][];
            /** Person Reference Ids */
            person_reference_ids?: components["schemas"]["Identifier"][];
            /** Style Reference Ids */
            style_reference_ids?: components["schemas"]["Identifier"][];
            /** @default none */
            default_person_mode: components["schemas"]["PersonMode"];
            /** Default Channels */
            default_channels?: components["schemas"]["NonBlank"][];
            /** @default auto */
            text_overlay_preference: components["schemas"]["TextOverlayPreference"];
            /**
             * Default Prompt
             * @default
             */
            default_prompt: string;
            /**
             * Brand Constraints
             * @default
             */
            brand_constraints: string;
            /**
             * Product Notes
             * @default
             */
            product_notes: string;
            setup_id: components["schemas"]["Identifier"];
            project_id: components["schemas"]["Identifier"];
            /**
             * Revision
             * @default 1
             */
            revision: number;
            /** Sources */
            sources?: {
                [key: string]: components["schemas"]["UserDecisionSource"];
            };
            /** Updated At */
            updated_at?: string;
        };
        /**
         * Receipt
         * @description Acknowledge an atomic command commit without implying task completion.
         */
        Receipt: {
            /** Command Id */
            command_id: string;
            /**
             * Duplicate
             * @default false
             */
            duplicate: boolean;
            /** Event Sequence */
            event_sequence: number;
            result: components["schemas"]["JsonMap"];
        };
        /** @enum {string} */
        ReferenceKind: "product" | "person" | "style" | "general";
        /** @enum {string} */
        ReferenceSlot: "product" | "person" | "style";
        /**
         * ResumeExecution
         * @description Continue a blocked invocation that has never reached SDK acceptance.
         */
        ResumeExecution: {
            command_id: components["schemas"]["Identifier"];
            /** Expected Revision */
            expected_revision: number;
        };
        /**
         * ReviseProduct
         * @description Save sourced user facts without converting model observations to facts.
         */
        ReviseProduct: {
            command_id: components["schemas"]["Identifier"];
            /** Expected Revision */
            expected_revision: number;
            /** Facts */
            facts: components["schemas"]["Fact"][];
            /** References */
            references: components["schemas"]["Identifier"][];
        };
        /**
         * Row
         * @description Arrange children horizontally.
         */
        Row: {
            id: components["schemas"]["Identifier"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "Row";
            /** Children */
            children: components["schemas"]["Identifier"][];
            /**
             * Gap
             * @default md
             * @enum {string}
             */
            gap: "sm" | "md";
        };
        /**
         * RunCancelledEvent
         * @description Report cancellation of a Run by its owner.
         */
        RunCancelledEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "run.cancelled";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
        };
        /**
         * RunCompletedEvent
         * @description Report successful completion of a Run.
         */
        RunCompletedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "run.completed";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
        };
        /**
         * RunEvent
         * @description Associate an original run event with its owning project and durable position.
         */
        RunEvent: {
            /**
             * Source
             * @default run
             * @constant
             */
            source: "run";
            /** Project Id */
            project_id: string;
            /** Execution Id */
            execution_id: string;
            /** Task Id */
            task_id?: string | null;
            /** Session Id */
            session_id: string;
            /** Sequence */
            sequence: number;
            event: components["schemas"]["RunEventPayload"];
        };
        /**
         * RunEventPage
         * @description Page a bounded journal window; an exhausted cursor can open a newer tail window.
         */
        RunEventPage: {
            /** Events */
            events: components["schemas"]["RunEvent"][];
            /** Next Cursor */
            next_cursor: string;
            /** Has More */
            has_more: boolean;
        };
        RunEventPayload: components["schemas"]["RunStartedEvent"] | components["schemas"]["RunResumedEvent"] | components["schemas"]["RunCompletedEvent"] | components["schemas"]["RunFailedEvent"] | components["schemas"]["RunCancelledEvent"] | components["schemas"]["RunPausedEvent"] | components["schemas"]["ModelStepStartedEvent"] | components["schemas"]["ModelStepCompletedEvent"] | components["schemas"]["ModelStartedEvent"] | components["schemas"]["ModelCompletedEvent"] | components["schemas"]["ModelFailedEvent"] | components["schemas"]["ToolStartedEvent"] | components["schemas"]["ToolCompletedEvent"] | components["schemas"]["ToolInterruptedEvent"] | components["schemas"]["HandoffStartedEvent"] | components["schemas"]["HandoffCompletedEvent"] | components["schemas"]["MessageStartedEvent"] | components["schemas"]["MessageTextDeltaEvent"] | components["schemas"]["MessageToolCallDeltaEvent"] | components["schemas"]["MessageRefusalDeltaEvent"] | components["schemas"]["MessageCompletedEvent"] | components["schemas"]["MessageAbortedEvent"] | components["schemas"]["ContextCompactionStartedEvent"] | components["schemas"]["ContextCompactionCompletedEvent"] | components["schemas"]["ContextCompactionFailedEvent"] | components["schemas"]["ContextCompactionCancelledEvent"];
        /**
         * RunFailedEvent
         * @description Report a business failure with safe public error details.
         */
        RunFailedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "run.failed";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Error Code */
            error_code: string;
            /** Error Message */
            error_message: string;
        };
        /**
         * RunPausedEvent
         * @description Report a paused Run and its pending interruption identities.
         */
        RunPausedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "run.paused";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /**
             * Interruption Ids
             * @default []
             */
            interruption_ids: string[];
        };
        /**
         * RunResumedEvent
         * @description Report continuation of an existing SDK Run.
         */
        RunResumedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "run.resumed";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
        };
        /**
         * RunStartedEvent
         * @description Report the start of a new SDK Run.
         */
        RunStartedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "run.started";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Agent Name */
            agent_name: string;
        };
        /**
         * SaveAnnotations
         * @description Replace a version's modification draft under optimistic concurrency.
         */
        SaveAnnotations: {
            command_id: components["schemas"]["Identifier"];
            /** Expected Revision */
            expected_revision: number;
            /** Notes */
            notes: components["schemas"]["ImageNote"][];
        };
        /**
         * SaveDelivery
         * @description Save the complete portfolio under optimistic concurrency.
         */
        SaveDelivery: {
            command_id: components["schemas"]["Identifier"];
            /** Expected Revision */
            expected_revision: number;
            title: components["schemas"]["NonBlank"];
            /** Publication Format */
            publication_format?: "plain" | null;
            /** Publication Text */
            publication_text: string;
            /** Artworks */
            artworks: components["schemas"]["Artwork"][];
        };
        /**
         * SaveModel
         * @description Save a complete versioned model draft under optimistic concurrency.
         */
        SaveModel: {
            command_id: components["schemas"]["Identifier"];
            /** Expected Revision */
            expected_revision: number;
            base_configuration_id: components["schemas"]["Identifier"] | null;
            api_type: components["schemas"]["ModelApiTypeName"];
            /** Base Url */
            base_url: string;
            /** Model Name */
            model_name: string;
            /**
             * Timeout Seconds
             * @default 120
             */
            timeout_seconds: number;
            text_options?: components["schemas"]["JsonMap"] | null;
            image_options?: components["schemas"]["JsonMap"] | null;
            credential_change: components["schemas"]["CredentialChange"];
        };
        /**
         * SaveProjectSetup
         * @description Save user-authored creative defaults against the observed setup revision.
         */
        SaveProjectSetup: {
            /** Product Reference Ids */
            product_reference_ids?: components["schemas"]["Identifier"][];
            /** Person Reference Ids */
            person_reference_ids?: components["schemas"]["Identifier"][];
            /** Style Reference Ids */
            style_reference_ids?: components["schemas"]["Identifier"][];
            /** @default none */
            default_person_mode: components["schemas"]["PersonMode"];
            /** Default Channels */
            default_channels?: components["schemas"]["NonBlank"][];
            /** @default auto */
            text_overlay_preference: components["schemas"]["TextOverlayPreference"];
            /**
             * Default Prompt
             * @default
             */
            default_prompt: string;
            /**
             * Brand Constraints
             * @default
             */
            brand_constraints: string;
            /**
             * Product Notes
             * @default
             */
            product_notes: string;
            command_id: components["schemas"]["Identifier"];
            /** Expected Revision */
            expected_revision: number;
        };
        /**
         * SelectAsset
         * @description Adopt a specific version after checking the current selection revision.
         */
        SelectAsset: {
            command_id: components["schemas"]["Identifier"];
            /** Expected Revision */
            expected_revision: number;
            asset_version_id: components["schemas"]["Identifier"];
        };
        /**
         * SendMessage
         * @description Accept text, image-only input, or both into the main conversation.
         */
        SendMessage: {
            command_id: components["schemas"]["Identifier"];
            /** Text */
            text: string;
            /** Attachment Version Ids */
            attachment_version_ids: components["schemas"]["Identifier"][];
            /** Target Execution Id */
            target_execution_id?: null;
            /** Referenced Task Ids */
            referenced_task_ids?: components["schemas"]["Identifier"][];
            /** Annotation References */
            annotation_references?: components["schemas"]["AnnotationReference"][];
            turn_overrides?: components["schemas"]["TurnOverrides"] | null;
        };
        /**
         * SessionResponse
         * @description Bootstrap payload combining CSRF protection with current auth state.
         */
        SessionResponse: {
            /** Csrf Token */
            csrf_token: string;
            /** Auth Enabled */
            auth_enabled: boolean;
            /** Authenticated */
            authenticated: boolean;
            user?: components["schemas"]["AuthUser"] | null;
        };
        /**
         * Snapshot
         * @description Return one consistent project view and global event watermark.
         */
        Snapshot: {
            project: components["schemas"]["Project"];
            /** Event Sequence */
            event_sequence: number;
            /** Messages */
            messages: components["schemas"]["Message"][];
            /** Executions */
            executions: components["schemas"]["Execution"][];
            /** Asset Versions */
            asset_versions: components["schemas"]["AssetVersion"][];
            product_revision: components["schemas"]["ProductRevision"] | null;
            project_setup?: components["schemas"]["ProjectSetup"] | null;
            /** Annotation Sets */
            annotation_sets?: components["schemas"]["AnnotationSet"][];
            /** Selections */
            selections?: components["schemas"]["AssetSelection"][];
            /** Agent Tasks */
            agent_tasks?: components["schemas"]["AgentTask"][];
            /** Deliveries */
            deliveries?: components["schemas"]["Delivery"][];
            /** A2Ui Surfaces */
            a2ui_surfaces?: components["schemas"]["A2UISurface"][];
        };
        /**
         * SubmitSurfaceAction
         * @description Confirm one revision of an interactive clarification surface.
         */
        SubmitSurfaceAction: {
            command_id: components["schemas"]["Identifier"];
            /** Expected Revision */
            expected_revision: number;
            action_id: components["schemas"]["ActionId"];
            values?: components["schemas"]["JsonMap"];
            /** Attachment Version Ids */
            attachment_version_ids?: components["schemas"]["Identifier"][];
        };
        /** @enum {string} */
        SurfaceState: "open" | "submitted" | "superseded" | "dismissed";
        /**
         * SurfaceSubmission
         * @description Retain the exact card action and the original turn in the user message.
         */
        SurfaceSubmission: {
            surface_id: components["schemas"]["Identifier"];
            execution_id: components["schemas"]["Identifier"];
            /**
             * Action Id
             * @enum {string}
             */
            action_id: "submit_clarification" | "use_defaults";
            values: components["schemas"]["JsonMap"];
        };
        /**
         * SystemMessage
         * @description Represent model instructions supplied through the system role.
         */
        SystemMessage: {
            /** Message Id */
            message_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            role: "system";
            /** Content */
            content: string;
        };
        /**
         * TaskDetail
         * @description Return task controls and input consumption; SDK events use the project stream.
         */
        TaskDetail: {
            task: components["schemas"]["AgentTask"];
            /**
             * Can Followup
             * @default false
             */
            can_followup: boolean;
            /**
             * Can Interrupt
             * @default false
             */
            can_interrupt: boolean;
            /** Messages */
            messages?: components["schemas"]["TaskMessageStatus"][];
        };
        /**
         * TaskMessageStatus
         * @description Show durable control acceptance separately from actual model consumption.
         */
        TaskMessageStatus: {
            /** Command Id */
            command_id: string;
            /** Text */
            text: string;
            /**
             * State
             * @enum {string}
             */
            state: "pending" | "received" | "delivered" | "consumed" | "retained" | "revoked" | "rejected";
            /** Message Id */
            message_id?: string | null;
            /** Step Id */
            step_id?: string | null;
        };
        /**
         * TestModel
         * @description Authorize one bounded test of an exact immutable draft.
         */
        TestModel: {
            command_id: components["schemas"]["Identifier"];
            configuration_id: components["schemas"]["Identifier"];
            /** Checks */
            checks: components["schemas"]["CheckName"][];
            /** Max Provider Calls */
            max_provider_calls: number;
        };
        /**
         * Text
         * @description Render plain instructional text.
         */
        Text: {
            id: components["schemas"]["Identifier"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "Text";
            text: components["schemas"]["DisplayText"];
            /**
             * Variant
             * @default body
             * @enum {string}
             */
            variant: "title" | "subtitle" | "body" | "caption";
        };
        /**
         * TextBlock
         * @description Represent one provider-neutral text input block.
         */
        TextBlock: {
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "text";
            /** Text */
            text: string;
        };
        /**
         * TextField
         * @description Collect bounded plain text.
         */
        TextField: {
            id: components["schemas"]["Identifier"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "TextField";
            label: components["schemas"]["DisplayText"];
            placeholder?: components["schemas"]["DisplayText"] | null;
            /**
             * Multiline
             * @default false
             */
            multiline: boolean;
            bind: components["schemas"]["Binding"];
            /**
             * Required
             * @default false
             */
            required: boolean;
            /**
             * Maxlength
             * @default 500
             */
            maxLength: number;
        };
        /**
         * TextLayer
         * @description Place editable copy within a normalized region of its background image.
         */
        TextLayer: {
            layer_id: components["schemas"]["Identifier"];
            /**
             * Kind
             * @default title
             * @enum {string}
             */
            kind: "title" | "subtitle" | "selling_point";
            /** Text */
            text: string;
            /**
             * X
             * @default 0.06
             */
            x: number;
            /**
             * Y
             * @default 0.06
             */
            y: number;
            /**
             * Width
             * @default 0.7
             */
            width: number;
            /**
             * Height
             * @default 0.3
             */
            height: number;
            /**
             * Font Size
             * @default 64
             */
            font_size: number;
            /**
             * Line Height
             * @default 1.35
             */
            line_height: number;
            /**
             * Font Family
             * @default sans
             * @enum {string}
             */
            font_family: "sans" | "serif";
            /**
             * Color
             * @default #183c2b
             */
            color: string;
            /**
             * Align
             * @default left
             * @enum {string}
             */
            align: "left" | "center" | "right";
        };
        /**
         * TextModelOptions
         * @description Implemented text generation options exposed by model settings.
         */
        TextModelOptions: {
            /** Max Output Tokens */
            max_output_tokens: number;
        };
        /** @enum {string} */
        TextOverlayPreference: "auto" | "with_text" | "clean_no_text";
        /**
         * Toggle
         * @description Collect a boolean at a declared model path.
         */
        Toggle: {
            id: components["schemas"]["Identifier"];
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            type: "Toggle";
            label: components["schemas"]["DisplayText"];
            description?: components["schemas"]["DisplayText"] | null;
            bind: components["schemas"]["Binding"];
        };
        /**
         * ToolCall
         * @description Represent one Tool call declared by an Assistant message.
         */
        ToolCall: {
            /** Id */
            id: string;
            /** Name */
            name: string;
            /** Arguments */
            arguments: string;
        };
        /**
         * ToolCompletedEvent
         * @description Report a confirmed Tool result and its model-visible message.
         */
        ToolCompletedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "tool.completed";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Step Id */
            step_id: string;
            /** Assistant Message Id */
            assistant_message_id: string;
            /** Call Id */
            call_id: string;
            /** Tool Code */
            tool_code: string;
            /** Result Message Id */
            result_message_id: string;
            /** Ok */
            ok: boolean;
        };
        /**
         * ToolInterruptedEvent
         * @description Report a Tool action paused for an external decision.
         */
        ToolInterruptedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "tool.interrupted";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Step Id */
            step_id: string;
            /** Assistant Message Id */
            assistant_message_id: string;
            /** Call Id */
            call_id: string;
            /** Tool Code */
            tool_code: string;
            /** Interruption Id */
            interruption_id: string;
        };
        /**
         * ToolMessage
         * @description Represent the model-visible result for one declared Tool call.
         */
        ToolMessage: {
            /** Message Id */
            message_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            role: "tool";
            /** Content */
            content: string;
            /** Tool Call Id */
            tool_call_id: string;
        };
        /**
         * ToolStartedEvent
         * @description Report the start of an authorized Tool execution.
         */
        ToolStartedEvent: {
            /** Event Id */
            event_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            kind: "tool.started";
            /**
             * Timestamp
             * Format: date-time
             */
            timestamp?: string;
            /**
             * Schema Version
             * @default 1
             * @constant
             */
            schema_version: 1;
            /** Run Id */
            run_id: string;
            /** Step Id */
            step_id: string;
            /** Assistant Message Id */
            assistant_message_id: string;
            /** Call Id */
            call_id: string;
            /** Tool Code */
            tool_code: string;
        };
        /**
         * TurnOverrides
         * @description Carry explicit intent selections for one conversation turn.
         */
        TurnOverrides: {
            person_mode?: components["schemas"]["PersonMode"] | null;
            /** Channels */
            channels?: components["schemas"]["NonBlank"][] | null;
            text_overlay_preference?: components["schemas"]["TextOverlayPreference"] | null;
            aspect_ratio?: components["schemas"]["AspectRatio"] | null;
        };
        /**
         * UpdateProject
         * @description Rename or archive a workspace using optimistic concurrency.
         */
        UpdateProject: {
            command_id: components["schemas"]["Identifier"];
            /** Expected Revision */
            expected_revision: number;
            title: components["schemas"]["NonBlank"];
            /** Archived */
            archived: boolean;
        };
        /**
         * UserDecisionSource
         * @description Identify the user command and exact revision, surface, or message behind a decision.
         */
        UserDecisionSource: {
            /**
             * Kind
             * @enum {string}
             */
            kind: "project_setup" | "turn_override" | "a2ui_submission";
            command_id: components["schemas"]["Identifier"];
            setup_id?: components["schemas"]["Identifier"] | null;
            /** Setup Revision */
            setup_revision?: number | null;
            message_id?: components["schemas"]["Identifier"] | null;
            surface_id?: components["schemas"]["Identifier"] | null;
        };
        /**
         * UserMessage
         * @description Represent user input accepted by the public Message boundary.
         */
        UserMessage: {
            /** Message Id */
            message_id?: string;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            role: "user";
            /** Content */
            content: string | (components["schemas"]["TextBlock"] | components["schemas"]["ImageBlock"])[];
        };
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    health_api_v1_health_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["HealthResponse"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    session_info_api_v1_session_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["SessionResponse"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    login_api_v1_auth_login_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["LoginRequest"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LoginResponse"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    logout_api_v1_auth_logout_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["LogoutResponse"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    credit_summary_api_v1_credits_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreditSummary"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    capabilities_api_v1_capabilities_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JsonMap"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    command_receipt_api_v1_commands__command_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                command_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    api_types_api_v1_admin_model_api_types_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelApiTypes"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    models_api_v1_admin_models_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelSettingsSnapshot"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    model_api_v1_admin_models__role__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                role: "text" | "vision" | "image";
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelSettingsSnapshot"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    receipt_api_v1_admin_model_commands__command_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                command_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelReceipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    save_api_v1_admin_models__role__drafts_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                role: "text" | "vision" | "image";
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SaveModel"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelReceipt"];
                };
            };
            /** @description Created */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelReceipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    test_api_v1_admin_models__role__tests_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                role: "text" | "vision" | "image";
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["TestModel"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelReceipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    model_test_api_v1_admin_model_tests__test_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                test_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelTestSnapshot"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    retry_preview_api_v1_admin_model_tests__test_id__preview_retrievals_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                test_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Command"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelReceipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    activate_api_v1_admin_model_activations_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ActivateModels"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelReceipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    deactivate_api_v1_admin_models__role__deactivations_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                role: "text" | "vision" | "image";
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["DeactivateModel"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ModelReceipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    fixture_api_v1_admin_model_test_fixture_get: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    preview_api_v1_admin_model_tests__test_id__previews__preview_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                test_id: string;
                preview_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    execution_history_api_v1_projects__project_id__executions__execution_id__events_history_get: {
        parameters: {
            query?: {
                after_cursor?: string | null;
                limit?: number;
            };
            header?: never;
            path: {
                project_id: string;
                execution_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RunEventPage"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    task_history_api_v1_projects__project_id__tasks__task_id__events_history_get: {
        parameters: {
            query?: {
                after_cursor?: string | null;
                limit?: number;
            };
            header?: never;
            path: {
                project_id: string;
                task_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["RunEventPage"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    project_events_api_v1_projects__project_id__events_get: {
        parameters: {
            query?: {
                after_sequence?: number;
            };
            header?: {
                "last-event-id"?: string | null;
            };
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": unknown;
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    model_events_api_v1_model_settings_events_get: {
        parameters: {
            query?: {
                after_sequence?: number;
            };
            header?: {
                "last-event-id"?: string | null;
            };
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": unknown;
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    list_projects_api_v1_projects_get: {
        parameters: {
            query?: {
                cursor?: string | null;
                limit?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JsonMap"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_project_api_v1_projects_post: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateProject"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    update_project_api_v1_projects__project_id__patch: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["UpdateProject"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    snapshot_api_v1_projects__project_id__snapshot_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Snapshot"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    revise_product_api_v1_projects__project_id__product_revisions_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReviseProduct"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    save_setup_api_v1_projects__project_id__setup_put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SaveProjectSetup"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    messages_api_v1_projects__project_id__messages_get: {
        parameters: {
            query?: {
                after_chat_sequence?: number;
                limit?: number;
            };
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["JsonMap"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    send_message_api_v1_projects__project_id__messages_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SendMessage"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    task_detail_api_v1_projects__project_id__tasks__task_id__get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                task_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["TaskDetail"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    control_task_api_v1_projects__project_id__tasks__task_id__controls_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                task_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ControlTask"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    submit_surface_action_api_v1_projects__project_id__surfaces__surface_id__actions_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                surface_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SubmitSurfaceAction"];
            };
        };
        responses: {
            /** @description Successful Response */
            202: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    cancel_execution_api_v1_projects__project_id__executions__execution_id__cancellations_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                execution_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Command"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    resume_execution_api_v1_projects__project_id__executions__execution_id__resumptions_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                execution_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ResumeExecution"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    upload_api_v1_projects__project_id__uploads_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "multipart/form-data": components["schemas"]["Body_upload_api_v1_projects__project_id__uploads_post"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    image_content_api_v1_projects__project_id__asset_versions__version_id__content_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                version_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                    "image/jpeg": string;
                    "image/webp": string;
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    save_annotations_api_v1_projects__project_id__asset_versions__version_id__annotations_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                version_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SaveAnnotations"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    select_asset_api_v1_projects__project_id__assets__asset_id__selection_put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                asset_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SelectAsset"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    create_export_api_v1_projects__project_id__exports_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["CreateExport"];
            };
        };
        responses: {
            /** @description Successful Response */
            201: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    export_content_api_v1_projects__project_id__exports__export_id__content_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                export_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/zip": string;
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    save_delivery_api_v1_projects__project_id__deliveries__delivery_id__put: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                delivery_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["SaveDelivery"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["Receipt"];
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    artwork_content_api_v1_projects__project_id__deliveries__delivery_id__artworks__artwork_id__content_get: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                delivery_id: string;
                artwork_id: string;
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
    artwork_preview_api_v1_projects__project_id__deliveries__delivery_id__artworks__artwork_id__previews_post: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                project_id: string;
                delivery_id: string;
                artwork_id: string;
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PreviewArtwork"];
            };
        };
        responses: {
            /** @description Successful Response */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "image/png": string;
                };
            };
            /** @description Bad Request */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unauthorized */
            401: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Payment Required */
            402: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Forbidden */
            403: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Not Found */
            404: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Conflict */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Request Entity Too Large */
            413: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unsupported Media Type */
            415: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Unprocessable Entity */
            422: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Too Many Requests */
            429: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
            /** @description Service Unavailable */
            503: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["ErrorResponse"];
                };
            };
        };
    };
}
