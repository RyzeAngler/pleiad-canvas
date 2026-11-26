/** Generated from the Python contracts. Run npm run contracts:generate; do not edit. */
export type paths = Record<string, never>;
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
            /** @default null */
            submitted_values: components["schemas"]["JsonMap"] | null;
            /** @default null */
            submitted_message_id: components["schemas"]["Identifier"] | null;
            /** Created At */
            created_at?: string;
        };
        /** @enum {string} */
        ActionId: "submit_clarification" | "use_defaults" | "dismiss";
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
            /**
             * Scope Id
             * @default null
             */
            scope_id: string | null;
            /**
             * Member Id
             * @default null
             */
            member_id: string | null;
            /**
             * Session Id
             * @default null
             */
            session_id: string | null;
            /**
             * Revision
             * @default 1
             */
            revision: number;
            /**
             * Run Id
             * @default null
             */
            run_id: string | null;
            /**
             * Output
             * @default null
             */
            output: string | null;
            /**
             * Reason
             * @default null
             */
            reason: string | null;
            /** Created At */
            created_at?: string;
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
            /** @default null */
            description: components["schemas"]["DisplayText"] | null;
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
            /** @default null */
            reference_kind: components["schemas"]["ReferenceKind"] | null;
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
            /**
             * Content
             * @default null
             */
            content: string | null;
            /**
             * Tool Calls
             * @default []
             */
            tool_calls: components["schemas"]["ToolCall"][];
            /**
             * Refusal
             * @default null
             */
            refusal: string | null;
        };
        Binding: string;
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
        /**
         * ChoiceOption
         * @description Give a choice a stable submitted value and a readable label.
         */
        ChoiceOption: {
            value: components["schemas"]["OptionValue"];
            label: components["schemas"]["DisplayText"];
            /** @default null */
            description: components["schemas"]["DisplayText"] | null;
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
            /** @default null */
            description: components["schemas"]["DisplayText"] | null;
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
            /** @default null */
            customPlaceholder: components["schemas"]["DisplayText"] | null;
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
            /**
             * Previous Through Sequence
             * @default null
             */
            previous_through_sequence: number | null;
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
            /**
             * Image Tokens
             * @default null
             */
            image_tokens: number | null;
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
            /**
             * Parent Run Id
             * @default null
             */
            parent_run_id: string | null;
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
            /**
             * Parent Run Id
             * @default null
             */
            parent_run_id: string | null;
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
            /**
             * Parent Run Id
             * @default null
             */
            parent_run_id: string | null;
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
            /**
             * Parent Run Id
             * @default null
             */
            parent_run_id: string | null;
            /** Trigger Reasons */
            trigger_reasons: components["schemas"]["CompactionTrigger"][];
            /** Compact At */
            compact_at: number;
            /** Available Tokens */
            available_tokens: number;
            before: components["schemas"]["CompactionTokens"];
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
            /**
             * Publication Format
             * @default null
             */
            publication_format: "plain" | null;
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
        /** EntityChange[Literal['a2ui_surface'], A2UISurface] */
        EntityChange_Literal__a2ui_surface___A2UISurface_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "a2ui_surface";
            entity: components["schemas"]["A2UISurface"];
            project: components["schemas"]["Project"];
        };
        /** EntityChange[Literal['agent_task'], AgentTask] */
        EntityChange_Literal__agent_task___AgentTask_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "agent_task";
            entity: components["schemas"]["AgentTask"];
            project: components["schemas"]["Project"];
        };
        /** EntityChange[Literal['annotation_set'], AnnotationSet] */
        EntityChange_Literal__annotation_set___AnnotationSet_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "annotation_set";
            entity: components["schemas"]["AnnotationSet"];
            project: components["schemas"]["Project"];
        };
        /** EntityChange[Literal['asset_selection'], AssetSelection] */
        EntityChange_Literal__asset_selection___AssetSelection_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "asset_selection";
            entity: components["schemas"]["AssetSelection"];
            project: components["schemas"]["Project"];
        };
        /** EntityChange[Literal['asset_version'], AssetVersion] */
        EntityChange_Literal__asset_version___AssetVersion_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "asset_version";
            entity: components["schemas"]["AssetVersion"];
            project: components["schemas"]["Project"];
        };
        /** EntityChange[Literal['delivery'], Delivery] */
        EntityChange_Literal__delivery___Delivery_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "delivery";
            entity: components["schemas"]["Delivery"];
            project: components["schemas"]["Project"];
        };
        /** EntityChange[Literal['execution'], Execution] */
        EntityChange_Literal__execution___Execution_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "execution";
            entity: components["schemas"]["Execution"];
            project: components["schemas"]["Project"];
        };
        /** EntityChange[Literal['export_archive'], ExportArchive] */
        EntityChange_Literal__export_archive___ExportArchive_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "export_archive";
            entity: components["schemas"]["ExportArchive"];
            project: components["schemas"]["Project"];
        };
        /** EntityChange[Literal['message'], Message] */
        EntityChange_Literal__message___Message_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "message";
            entity: components["schemas"]["Message"];
            project: components["schemas"]["Project"];
        };
        /** EntityChange[Literal['product_revision'], ProductRevision] */
        EntityChange_Literal__product_revision___ProductRevision_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "product_revision";
            entity: components["schemas"]["ProductRevision"];
            project: components["schemas"]["Project"];
        };
        /** EntityChange[Literal['project'], Project] */
        EntityChange_Literal__project___Project_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "project";
            entity: components["schemas"]["Project"];
            project: components["schemas"]["Project"];
        };
        /** EntityChange[Literal['project_setup'], ProjectSetup] */
        EntityChange_Literal__project_setup___ProjectSetup_: {
            /**
             * Source
             * @default product
             * @constant
             */
            source: "product";
            /** Sequence */
            sequence: number;
            /** Project Id */
            project_id: string;
            /** Type */
            type: string;
            /** Entity Id */
            entity_id: string;
            /** Revision */
            revision: number;
            /**
             * @description discriminator enum property added by openapi-typescript
             * @enum {string}
             */
            entity_kind: "project_setup";
            entity: components["schemas"]["ProjectSetup"];
            project: components["schemas"]["Project"];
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
            /**
             * Run Id
             * @default null
             */
            run_id: string | null;
            /**
             * Reason
             * @default null
             */
            reason: string | null;
            /** @default null */
            usage: components["schemas"]["JsonMap"] | null;
            /**
             * Model Configuration Id
             * @default null
             */
            model_configuration_id: string | null;
            /**
             * Model Binding Fingerprint
             * @default null
             */
            model_binding_fingerprint: string | null;
            /**
             * Vision Configuration Id
             * @default null
             */
            vision_configuration_id: string | null;
            /**
             * Vision Binding Fingerprint
             * @default null
             */
            vision_binding_fingerprint: string | null;
            /**
             * Image Configuration Id
             * @default null
             */
            image_configuration_id: string | null;
            /**
             * Image Binding Fingerprint
             * @default null
             */
            image_binding_fingerprint: string | null;
            /**
             * Started At
             * @default null
             */
            started_at: string | null;
            /**
             * Finished At
             * @default null
             */
            finished_at: string | null;
            /** Created At */
            created_at?: string;
        };
        /** @enum {string} */
        ExecutionState: "queued" | "running" | "waiting_input" | "waiting_children" | "blocked" | "cancelling" | "succeeded" | "partial" | "failed" | "cancelled";
        /**
         * ExportArchive
         * @description Freeze a downloadable archive and its exact source version manifest.
         */
        ExportArchive: {
            /** Export Id */
            export_id: string;
            /** Project Id */
            project_id: string;
            /** Asset Version Ids */
            asset_version_ids: string[];
            /** Task Ids */
            task_ids?: string[];
            /**
             * Execution Id
             * @default null
             */
            execution_id: string | null;
            /** Content Hash */
            content_hash: string;
            /** Created At */
            created_at?: string;
        };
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
            /**
             * Width
             * @default null
             */
            width: number | null;
            /**
             * Height
             * @default null
             */
            height: number | null;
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
            /** @default null */
            a2ui_submission: components["schemas"]["SurfaceSubmission"] | null;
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
            /**
             * Id
             * @default null
             */
            id: string | null;
            /**
             * Name
             * @default null
             */
            name: string | null;
            /**
             * Arguments Delta
             * @default
             */
            arguments_delta: string;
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
            /**
             * Input Tokens
             * @default null
             */
            input_tokens: number | null;
            /**
             * Output Tokens
             * @default null
             */
            output_tokens: number | null;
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
        NonBlank: string;
        OptionValue: string;
        /** @enum {string} */
        PersonMode: "none" | "hands_only" | "body_without_face" | "model_with_face";
        ProductChangedEvent: components["schemas"]["EntityChange_Literal__project___Project_"] | components["schemas"]["EntityChange_Literal__message___Message_"] | components["schemas"]["EntityChange_Literal__execution___Execution_"] | components["schemas"]["EntityChange_Literal__asset_version___AssetVersion_"] | components["schemas"]["EntityChange_Literal__product_revision___ProductRevision_"] | components["schemas"]["EntityChange_Literal__project_setup___ProjectSetup_"] | components["schemas"]["EntityChange_Literal__annotation_set___AnnotationSet_"] | components["schemas"]["EntityChange_Literal__asset_selection___AssetSelection_"] | components["schemas"]["EntityChange_Literal__agent_task___AgentTask_"] | components["schemas"]["EntityChange_Literal__delivery___Delivery_"] | components["schemas"]["EntityChange_Literal__a2ui_surface___A2UISurface_"] | components["schemas"]["EntityChange_Literal__export_archive___ExportArchive_"];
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
            /**
             * Archived At
             * @default null
             */
            archived_at: string | null;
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
        /** @enum {string} */
        ReferenceKind: "product" | "person" | "style" | "general";
        /** @enum {string} */
        ReferenceSlot: "product" | "person" | "style";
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
            /**
             * Task Id
             * @default null
             */
            task_id: string | null;
            /** Session Id */
            session_id: string;
            /** Sequence */
            sequence: number;
            event: components["schemas"]["RunEventPayload"];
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
         * TaskDetailEvent
         * @description Publish task control availability and input consumption.
         */
        TaskDetailEvent: {
            /**
             * Source
             * @default task
             * @constant
             */
            source: "task";
            /** Project Id */
            project_id: string;
            /** Task Id */
            task_id: string;
            detail: components["schemas"]["TaskDetail"];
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
            /**
             * Message Id
             * @default null
             */
            message_id: string | null;
            /**
             * Step Id
             * @default null
             */
            step_id: string | null;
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
            /** @default null */
            placeholder: components["schemas"]["DisplayText"] | null;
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
            /** @default null */
            description: components["schemas"]["DisplayText"] | null;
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
            /** @default null */
            setup_id: components["schemas"]["Identifier"] | null;
            /**
             * Setup Revision
             * @default null
             */
            setup_revision: number | null;
            /** @default null */
            message_id: components["schemas"]["Identifier"] | null;
            /** @default null */
            surface_id: components["schemas"]["Identifier"] | null;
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
        ProjectEvent: components["schemas"]["RunEvent"] | components["schemas"]["ProductChangedEvent"] | components["schemas"]["TaskDetailEvent"];
    };
    responses: never;
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export type operations = Record<string, never>;
