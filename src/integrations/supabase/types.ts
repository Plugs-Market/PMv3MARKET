export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.4"
  }
  public: {
    Tables: {
      admin_widget_orders: {
        Row: {
          key: string
          ordered_ids: string[]
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          key: string
          ordered_ids?: string[]
          updated_at?: string
        }
        Update: {
          key?: string
          ordered_ids?: string[]
          updated_at?: string
        }
        Relationships: []
      }
      ai_conversations: {
        Row: {
          created_at: string
          id: string
          title: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          title?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      ai_messages: {
        Row: {
          content: string
          conversation_id: string
          created_at: string
          id: string
          role: string
        }
        ComputedFields: never
        Insert: {
          content: string
          conversation_id: string
          created_at?: string
          id?: string
          role: string
        }
        Update: {
          content?: string
          conversation_id?: string
          created_at?: string
          id?: string
          role?: string
        }
        Relationships: [
          {
            foreignKeyName: "ai_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "ai_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      ai_rate_limit: {
        Row: {
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: []
      }
      api_credentials: {
        Row: {
          last_imported_from_env: boolean
          provider: string
          token_encrypted: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          last_imported_from_env?: boolean
          provider: string
          token_encrypted: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          last_imported_from_env?: boolean
          provider?: string
          token_encrypted?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      app_cron_config: {
        Row: {
          anon_key: string | null
          created_at: string
          cron_secret: string
          functions_base_url: string | null
          id: number
          last_ensured_at: string | null
          site_base_url: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          anon_key?: string | null
          created_at?: string
          cron_secret?: string
          functions_base_url?: string | null
          id?: number
          last_ensured_at?: string | null
          site_base_url?: string | null
          updated_at?: string
        }
        Update: {
          anon_key?: string | null
          created_at?: string
          cron_secret?: string
          functions_base_url?: string | null
          id?: number
          last_ensured_at?: string | null
          site_base_url?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      app_users: {
        Row: {
          avatar_url: string | null
          balance_eur: number
          ban_reason: string | null
          ban_until: string | null
          banned_at: string | null
          created_at: string
          grade: string
          grades: string[]
          id: string
          is_banned: boolean
          is_verified: boolean
          last_ip: string | null
          last_ip_at: string | null
          last_user_agent: string | null
          password_hash: string
          points_balance: number
          referral_code: string
          referral_points_claimed: number
          referred_by_chat_id: number | null
          referred_by_user_id: string | null
          seed_hash: string
          telegram_id: number | null
          ui_skin: string
          updated_at: string
          username: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          balance_eur?: number
          ban_reason?: string | null
          ban_until?: string | null
          banned_at?: string | null
          created_at?: string
          grade?: string
          grades?: string[]
          id?: string
          is_banned?: boolean
          is_verified?: boolean
          last_ip?: string | null
          last_ip_at?: string | null
          last_user_agent?: string | null
          password_hash: string
          points_balance?: number
          referral_code: string
          referral_points_claimed?: number
          referred_by_chat_id?: number | null
          referred_by_user_id?: string | null
          seed_hash: string
          telegram_id?: number | null
          ui_skin?: string
          updated_at?: string
          username: string
        }
        Update: {
          avatar_url?: string | null
          balance_eur?: number
          ban_reason?: string | null
          ban_until?: string | null
          banned_at?: string | null
          created_at?: string
          grade?: string
          grades?: string[]
          id?: string
          is_banned?: boolean
          is_verified?: boolean
          last_ip?: string | null
          last_ip_at?: string | null
          last_user_agent?: string | null
          password_hash?: string
          points_balance?: number
          referral_code?: string
          referral_points_claimed?: number
          referred_by_chat_id?: number | null
          referred_by_user_id?: string | null
          seed_hash?: string
          telegram_id?: number | null
          ui_skin?: string
          updated_at?: string
          username?: string
        }
        Relationships: []
      }
      automation_leases: {
        Row: {
          locked_until: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          locked_until?: string
          name: string
          updated_at?: string
        }
        Update: {
          locked_until?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      automation_secrets: {
        Row: {
          created_at: string
          id: number
          token: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: number
          token?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: number
          token?: string
          updated_at?: string
        }
        Relationships: []
      }
      backup_history: {
        Row: {
          cancel_requested: boolean
          created_at: string
          cursor: Json | null
          drive_file_id: string | null
          drive_view_link: string | null
          error: string | null
          file_name: string | null
          finished_at: string | null
          id: string
          kind: string
          media_done: number
          media_pending: number
          media_total: number
          media_uploaded: number
          phase: string | null
          progress_percent: number
          rows_count: number | null
          rows_done: number
          size_bytes: number | null
          started_at: string
          started_by: string | null
          status: string
          summary: Json | null
          tables_count: number | null
          tables_done: number
          tables_total: number
          trigger: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cancel_requested?: boolean
          created_at?: string
          cursor?: Json | null
          drive_file_id?: string | null
          drive_view_link?: string | null
          error?: string | null
          file_name?: string | null
          finished_at?: string | null
          id?: string
          kind?: string
          media_done?: number
          media_pending?: number
          media_total?: number
          media_uploaded?: number
          phase?: string | null
          progress_percent?: number
          rows_count?: number | null
          rows_done?: number
          size_bytes?: number | null
          started_at?: string
          started_by?: string | null
          status?: string
          summary?: Json | null
          tables_count?: number | null
          tables_done?: number
          tables_total?: number
          trigger?: string
          updated_at?: string
        }
        Update: {
          cancel_requested?: boolean
          created_at?: string
          cursor?: Json | null
          drive_file_id?: string | null
          drive_view_link?: string | null
          error?: string | null
          file_name?: string | null
          finished_at?: string | null
          id?: string
          kind?: string
          media_done?: number
          media_pending?: number
          media_total?: number
          media_uploaded?: number
          phase?: string | null
          progress_percent?: number
          rows_count?: number | null
          rows_done?: number
          size_bytes?: number | null
          started_at?: string
          started_by?: string | null
          status?: string
          summary?: Json | null
          tables_count?: number | null
          tables_done?: number
          tables_total?: number
          trigger?: string
          updated_at?: string
        }
        Relationships: []
      }
      backup_jobs: {
        Row: {
          attempts: number
          cancel_requested: boolean
          created_at: string
          history_id: string | null
          id: string
          kind: string
          last_error: string | null
          lease_expires_at: string | null
          lease_token: string | null
          next_run_at: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          cancel_requested?: boolean
          created_at?: string
          history_id?: string | null
          id?: string
          kind?: string
          last_error?: string | null
          lease_expires_at?: string | null
          lease_token?: string | null
          next_run_at?: string
          status?: string
          updated_at?: string
        }
        Update: {
          attempts?: number
          cancel_requested?: boolean
          created_at?: string
          history_id?: string | null
          id?: string
          kind?: string
          last_error?: string | null
          lease_expires_at?: string | null
          lease_token?: string | null
          next_run_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "backup_jobs_history_id_fkey"
            columns: ["history_id"]
            isOneToOne: true
            referencedRelation: "backup_history"
            referencedColumns: ["id"]
          },
        ]
      }
      backup_media_index: {
        Row: {
          bucket: string
          drive_file_id: string | null
          id: string
          path: string
          size: number
          uploaded_at: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          drive_file_id?: string | null
          id?: string
          path: string
          size?: number
          uploaded_at?: string
        }
        Update: {
          bucket?: string
          drive_file_id?: string | null
          id?: string
          path?: string
          size?: number
          uploaded_at?: string
        }
        Relationships: []
      }
      backup_settings: {
        Row: {
          backup_hour: number
          created_at: string
          cron_secret: string
          drive_folder_id: string | null
          drive_folder_name: string | null
          enabled: boolean
          frequency_hours: number
          id: string
          last_error: string | null
          last_media_run_at: string | null
          last_run_at: string | null
          last_status: string | null
          media_buckets: string[]
          retention_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          backup_hour?: number
          created_at?: string
          cron_secret?: string
          drive_folder_id?: string | null
          drive_folder_name?: string | null
          enabled?: boolean
          frequency_hours?: number
          id?: string
          last_error?: string | null
          last_media_run_at?: string | null
          last_run_at?: string | null
          last_status?: string | null
          media_buckets?: string[]
          retention_count?: number
          updated_at?: string
        }
        Update: {
          backup_hour?: number
          created_at?: string
          cron_secret?: string
          drive_folder_id?: string | null
          drive_folder_name?: string | null
          enabled?: boolean
          frequency_hours?: number
          id?: string
          last_error?: string | null
          last_media_run_at?: string | null
          last_run_at?: string | null
          last_status?: string | null
          media_buckets?: string[]
          retention_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      balance_adjustments: {
        Row: {
          admin_id: string | null
          balance_after: number
          created_at: string
          delta: number
          id: string
          kind: string
          reason: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_id?: string | null
          balance_after?: number
          created_at?: string
          delta?: number
          id?: string
          kind: string
          reason?: string | null
          user_id: string
        }
        Update: {
          admin_id?: string | null
          balance_after?: number
          created_at?: string
          delta?: number
          id?: string
          kind?: string
          reason?: string | null
          user_id?: string
        }
        Relationships: []
      }
      banned_visitors: {
        Row: {
          ban_until: string | null
          banned_at: string
          banned_by: string | null
          last_ip_encrypted: string | null
          last_user_agent_encrypted: string | null
          reason: string | null
          visitor_id: string
        }
        ComputedFields: never
        Insert: {
          ban_until?: string | null
          banned_at?: string
          banned_by?: string | null
          last_ip_encrypted?: string | null
          last_user_agent_encrypted?: string | null
          reason?: string | null
          visitor_id: string
        }
        Update: {
          ban_until?: string | null
          banned_at?: string
          banned_by?: string | null
          last_ip_encrypted?: string | null
          last_user_agent_encrypted?: string | null
          reason?: string | null
          visitor_id?: string
        }
        Relationships: []
      }
      bitcoin_wallet: {
        Row: {
          address: string | null
          created_at: string
          id: number
          next_derivation_index: number
          private_key_encrypted: string | null
          public_key: string | null
          seed_encrypted: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          id?: number
          next_derivation_index?: number
          private_key_encrypted?: string | null
          public_key?: string | null
          seed_encrypted?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          id?: number
          next_derivation_index?: number
          private_key_encrypted?: string | null
          public_key?: string | null
          seed_encrypted?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      bitrefill_invoices: {
        Row: {
          amount_eur: number | null
          created_at: string
          id: string
          invoice_id: string | null
          order_id: string | null
          order_item_id: string | null
          raw: Json | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_eur?: number | null
          created_at?: string
          id?: string
          invoice_id?: string | null
          order_id?: string | null
          order_item_id?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_eur?: number | null
          created_at?: string
          id?: string
          invoice_id?: string | null
          order_id?: string | null
          order_item_id?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "bitrefill_invoices_order_item_id_fkey"
            columns: ["order_item_id"]
            isOneToOne: false
            referencedRelation: "order_items"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_categories: {
        Row: {
          created_at: string
          description: string | null
          id: string
          name: string
          parent_id: string | null
          slug: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          name: string
          parent_id?: string | null
          slug: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          parent_id?: string | null
          slug?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "blog_categories_parent_id_fkey"
            columns: ["parent_id"]
            isOneToOne: false
            referencedRelation: "blog_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_comments: {
        Row: {
          author_name: string
          content: string
          created_at: string
          id: string
          is_hidden: boolean
          post_id: string
          updated_at: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          author_name: string
          content: string
          created_at?: string
          id?: string
          is_hidden?: boolean
          post_id: string
          updated_at?: string
          user_id?: string | null
        }
        Update: {
          author_name?: string
          content?: string
          created_at?: string
          id?: string
          is_hidden?: boolean
          post_id?: string
          updated_at?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "blog_comments_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "blog_posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "blog_comments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_post_views: {
        Row: {
          created_at: string
          id: string
          post_id: string
          user_id: string | null
          visitor_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          post_id: string
          user_id?: string | null
          visitor_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          post_id?: string
          user_id?: string | null
          visitor_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "blog_post_views_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "blog_posts"
            referencedColumns: ["id"]
          },
        ]
      }
      blog_posts: {
        Row: {
          author_name: string
          category_id: string | null
          content: string
          cover_image_url: string | null
          created_at: string
          excerpt: string | null
          id: string
          is_published: boolean
          published_at: string | null
          slug: string
          title: string
          updated_at: string
          views_count: number
        }
        ComputedFields: never
        Insert: {
          author_name?: string
          category_id?: string | null
          content?: string
          cover_image_url?: string | null
          created_at?: string
          excerpt?: string | null
          id?: string
          is_published?: boolean
          published_at?: string | null
          slug: string
          title: string
          updated_at?: string
          views_count?: number
        }
        Update: {
          author_name?: string
          category_id?: string | null
          content?: string
          cover_image_url?: string | null
          created_at?: string
          excerpt?: string | null
          id?: string
          is_published?: boolean
          published_at?: string | null
          slug?: string
          title?: string
          updated_at?: string
          views_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "blog_posts_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "blog_categories"
            referencedColumns: ["id"]
          },
        ]
      }
      btcpay_invoices: {
        Row: {
          additional_status: string | null
          amount_eur: number
          amount_paid_crypto: string | null
          btcpay_id: string
          checkout_link: string | null
          created_at: string
          credited_at: string | null
          id: string
          kind: string
          last_event: string | null
          notified_at: string | null
          order_id: string | null
          paid_at: string | null
          payment_flag: string | null
          raw: Json | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          additional_status?: string | null
          amount_eur: number
          amount_paid_crypto?: string | null
          btcpay_id: string
          checkout_link?: string | null
          created_at?: string
          credited_at?: string | null
          id?: string
          kind: string
          last_event?: string | null
          notified_at?: string | null
          order_id?: string | null
          paid_at?: string | null
          payment_flag?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          additional_status?: string | null
          amount_eur?: number
          amount_paid_crypto?: string | null
          btcpay_id?: string
          checkout_link?: string | null
          created_at?: string
          credited_at?: string | null
          id?: string
          kind?: string
          last_event?: string | null
          notified_at?: string | null
          order_id?: string | null
          paid_at?: string | null
          payment_flag?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      btcpay_settings: {
        Row: {
          api_key_encrypted: string | null
          enabled: boolean
          id: number
          invoice_expiration_minutes: number
          server_url: string | null
          speed_policy: string
          store_id: string | null
          updated_at: string
          webhook_id: string | null
          webhook_secret_encrypted: string | null
        }
        ComputedFields: never
        Insert: {
          api_key_encrypted?: string | null
          enabled?: boolean
          id?: number
          invoice_expiration_minutes?: number
          server_url?: string | null
          speed_policy?: string
          store_id?: string | null
          updated_at?: string
          webhook_id?: string | null
          webhook_secret_encrypted?: string | null
        }
        Update: {
          api_key_encrypted?: string | null
          enabled?: boolean
          id?: number
          invoice_expiration_minutes?: number
          server_url?: string | null
          speed_policy?: string
          store_id?: string | null
          updated_at?: string
          webhook_id?: string | null
          webhook_secret_encrypted?: string | null
        }
        Relationships: []
      }
      btcpay_webhook_events: {
        Row: {
          btcpay_invoice_id: string | null
          delivery_id: string | null
          error: string | null
          event_type: string | null
          id: string
          is_redelivery: boolean
          received_at: string
          result: string | null
          signature_ok: boolean
        }
        ComputedFields: never
        Insert: {
          btcpay_invoice_id?: string | null
          delivery_id?: string | null
          error?: string | null
          event_type?: string | null
          id?: string
          is_redelivery?: boolean
          received_at?: string
          result?: string | null
          signature_ok?: boolean
        }
        Update: {
          btcpay_invoice_id?: string | null
          delivery_id?: string | null
          error?: string | null
          event_type?: string | null
          id?: string
          is_redelivery?: boolean
          received_at?: string
          result?: string | null
          signature_ok?: boolean
        }
        Relationships: []
      }
      cart_items: {
        Row: {
          created_at: string
          gift_redemption_id: string | null
          id: string
          price: number
          product_id: string
          quantity: number
          selected_product_type: string | null
          user_id: string
          variant_id: string | null
          variant_label: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          gift_redemption_id?: string | null
          id?: string
          price?: number
          product_id: string
          quantity?: number
          selected_product_type?: string | null
          user_id: string
          variant_id?: string | null
          variant_label?: string | null
        }
        Update: {
          created_at?: string
          gift_redemption_id?: string | null
          id?: string
          price?: number
          product_id?: string
          quantity?: number
          selected_product_type?: string | null
          user_id?: string
          variant_id?: string | null
          variant_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "cart_items_gift_redemption_id_fkey"
            columns: ["gift_redemption_id"]
            isOneToOne: false
            referencedRelation: "gift_redemptions"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          created_at: string
          description: string | null
          exclusive_cart: boolean
          icon: string | null
          id: string
          image_url: string | null
          name: string
          reseller_hidden: boolean
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          exclusive_cart?: boolean
          icon?: string | null
          id?: string
          image_url?: string | null
          name: string
          reseller_hidden?: boolean
          sort_order?: number
        }
        Update: {
          created_at?: string
          description?: string | null
          exclusive_cart?: boolean
          icon?: string | null
          id?: string
          image_url?: string | null
          name?: string
          reseller_hidden?: boolean
          sort_order?: number
        }
        Relationships: []
      }
      category_shipping_methods: {
        Row: {
          category_id: string
          id: string
          shipping_method_id: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          id?: string
          shipping_method_id: string
        }
        Update: {
          category_id?: string
          id?: string
          shipping_method_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "category_shipping_methods_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "category_shipping_methods_shipping_method_id_fkey"
            columns: ["shipping_method_id"]
            isOneToOne: false
            referencedRelation: "shipping_methods"
            referencedColumns: ["id"]
          },
        ]
      }
      chat_bans: {
        Row: {
          banned_at: string
          banned_by: string
          expires_at: string | null
          id: string
          is_active: boolean
          reason: string | null
          telegram_chat_id: number | null
          user_id: string | null
          username: string
        }
        ComputedFields: never
        Insert: {
          banned_at?: string
          banned_by: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          reason?: string | null
          telegram_chat_id?: number | null
          user_id?: string | null
          username: string
        }
        Update: {
          banned_at?: string
          banned_by?: string
          expires_at?: string | null
          id?: string
          is_active?: boolean
          reason?: string | null
          telegram_chat_id?: number | null
          user_id?: string | null
          username?: string
        }
        Relationships: []
      }
      chat_members: {
        Row: {
          app_user_id: string | null
          encrypted_username: string
          first_message_at: string
          last_message_at: string
          message_count: number
          subject_key: string
          telegram_chat_id: number | null
        }
        ComputedFields: never
        Insert: {
          app_user_id?: string | null
          encrypted_username: string
          first_message_at?: string
          last_message_at?: string
          message_count?: number
          subject_key: string
          telegram_chat_id?: number | null
        }
        Update: {
          app_user_id?: string | null
          encrypted_username?: string
          first_message_at?: string
          last_message_at?: string
          message_count?: number
          subject_key?: string
          telegram_chat_id?: number | null
        }
        Relationships: []
      }
      contact_cart_request_items: {
        Row: {
          category_name: string | null
          created_at: string
          id: string
          price: number
          product_id: string | null
          product_name: string | null
          product_type: string | null
          quantity: number
          request_id: string
          variant_id: string | null
          variant_label: string | null
        }
        ComputedFields: never
        Insert: {
          category_name?: string | null
          created_at?: string
          id?: string
          price?: number
          product_id?: string | null
          product_name?: string | null
          product_type?: string | null
          quantity?: number
          request_id: string
          variant_id?: string | null
          variant_label?: string | null
        }
        Update: {
          category_name?: string | null
          created_at?: string
          id?: string
          price?: number
          product_id?: string | null
          product_name?: string | null
          product_type?: string | null
          quantity?: number
          request_id?: string
          variant_id?: string | null
          variant_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "contact_cart_request_items_request_id_fkey"
            columns: ["request_id"]
            isOneToOne: false
            referencedRelation: "contact_cart_requests"
            referencedColumns: ["id"]
          },
        ]
      }
      contact_cart_requests: {
        Row: {
          archived_at: string | null
          contact_label: string | null
          contact_platform: string | null
          contact_url: string | null
          created_at: string
          form_data: NonNullable<Json>
          id: string
          is_guest: boolean
          items_count: number
          message: string | null
          source: string
          status: string
          telegram_first_name: string | null
          telegram_id: number | null
          telegram_last_name: string | null
          telegram_username: string | null
          total: number
          updated_at: string
          user_id: string | null
          username: string | null
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          contact_label?: string | null
          contact_platform?: string | null
          contact_url?: string | null
          created_at?: string
          form_data?: NonNullable<Json>
          id?: string
          is_guest?: boolean
          items_count?: number
          message?: string | null
          source?: string
          status?: string
          telegram_first_name?: string | null
          telegram_id?: number | null
          telegram_last_name?: string | null
          telegram_username?: string | null
          total?: number
          updated_at?: string
          user_id?: string | null
          username?: string | null
        }
        Update: {
          archived_at?: string | null
          contact_label?: string | null
          contact_platform?: string | null
          contact_url?: string | null
          created_at?: string
          form_data?: NonNullable<Json>
          id?: string
          is_guest?: boolean
          items_count?: number
          message?: string | null
          source?: string
          status?: string
          telegram_first_name?: string | null
          telegram_id?: number | null
          telegram_last_name?: string | null
          telegram_username?: string | null
          total?: number
          updated_at?: string
          user_id?: string | null
          username?: string | null
        }
        Relationships: []
      }
      coupon_uses: {
        Row: {
          coupon_id: string
          id: string
          order_id: string | null
          used_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          coupon_id: string
          id?: string
          order_id?: string | null
          used_at?: string
          user_id: string
        }
        Update: {
          coupon_id?: string
          id?: string
          order_id?: string | null
          used_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "coupon_uses_coupon_id_fkey"
            columns: ["coupon_id"]
            isOneToOne: false
            referencedRelation: "coupons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "coupon_uses_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      coupons: {
        Row: {
          code: string
          created_at: string
          discount_type: string
          discount_value: number
          id: string
          is_active: boolean
          product_ids: string[] | null
          scope: string
          updated_at: string
          usage_limit: string
          uses_count: number
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          discount_type?: string
          discount_value?: number
          id?: string
          is_active?: boolean
          product_ids?: string[] | null
          scope?: string
          updated_at?: string
          usage_limit?: string
          uses_count?: number
        }
        Update: {
          code?: string
          created_at?: string
          discount_type?: string
          discount_value?: number
          id?: string
          is_active?: boolean
          product_ids?: string[] | null
          scope?: string
          updated_at?: string
          usage_limit?: string
          uses_count?: number
        }
        Relationships: []
      }
      custom_emoji_packs: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          name: string
          position: number
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          position?: number
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          position?: number
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      custom_emojis: {
        Row: {
          created_at: string
          id: string
          image_url: string
          pack_id: string
          position: number
          shortcode: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          image_url: string
          pack_id: string
          position?: number
          shortcode: string
        }
        Update: {
          created_at?: string
          id?: string
          image_url?: string
          pack_id?: string
          position?: number
          shortcode?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_emojis_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "custom_emoji_packs"
            referencedColumns: ["id"]
          },
        ]
      }
      custom_pages: {
        Row: {
          blocks: NonNullable<Json>
          created_at: string
          description: string | null
          id: string
          is_published: boolean
          show_in_nav: boolean
          slug: string
          sort_order: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          blocks?: NonNullable<Json>
          created_at?: string
          description?: string | null
          id?: string
          is_published?: boolean
          show_in_nav?: boolean
          slug: string
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          blocks?: NonNullable<Json>
          created_at?: string
          description?: string | null
          id?: string
          is_published?: boolean
          show_in_nav?: boolean
          slug?: string
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      discord_announcement_runs: {
        Row: {
          announcement_id: string | null
          channel_id: string | null
          error: string | null
          guild_id: string | null
          id: string
          message_id: string | null
          sent_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          announcement_id?: string | null
          channel_id?: string | null
          error?: string | null
          guild_id?: string | null
          id?: string
          message_id?: string | null
          sent_at?: string
          status: string
        }
        Update: {
          announcement_id?: string | null
          channel_id?: string | null
          error?: string | null
          guild_id?: string | null
          id?: string
          message_id?: string | null
          sent_at?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "discord_announcement_runs_announcement_id_fkey"
            columns: ["announcement_id"]
            isOneToOne: false
            referencedRelation: "discord_announcements"
            referencedColumns: ["id"]
          },
        ]
      }
      discord_announcements: {
        Row: {
          channel_id: string | null
          components: NonNullable<Json>
          content: string | null
          created_at: string
          embeds: NonNullable<Json>
          guild_id: string | null
          id: string
          last_channel_id: string | null
          last_error: string | null
          last_message_id: string | null
          last_sent_at: string | null
          name: string
          schedule_enabled: boolean
          schedule_interval_minutes: number
          schedule_next_run_at: string | null
          schedule_paused: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_id?: string | null
          components?: NonNullable<Json>
          content?: string | null
          created_at?: string
          embeds?: NonNullable<Json>
          guild_id?: string | null
          id?: string
          last_channel_id?: string | null
          last_error?: string | null
          last_message_id?: string | null
          last_sent_at?: string | null
          name?: string
          schedule_enabled?: boolean
          schedule_interval_minutes?: number
          schedule_next_run_at?: string | null
          schedule_paused?: boolean
          updated_at?: string
        }
        Update: {
          channel_id?: string | null
          components?: NonNullable<Json>
          content?: string | null
          created_at?: string
          embeds?: NonNullable<Json>
          guild_id?: string | null
          id?: string
          last_channel_id?: string | null
          last_error?: string | null
          last_message_id?: string | null
          last_sent_at?: string | null
          name?: string
          schedule_enabled?: boolean
          schedule_interval_minutes?: number
          schedule_next_run_at?: string | null
          schedule_paused?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      discord_automod_invite_filters: {
        Row: {
          alert_channel_id: string | null
          allowed_guild_ids: string[]
          allowed_invites: string[]
          ban_enabled: boolean
          ban_seconds: number
          block_before_send: boolean
          censor: boolean
          created_at: string
          custom_block_message: string | null
          discord_rule_id: string | null
          enabled: boolean
          guild_id: string
          id: string
          ignored_channel_ids: string[]
          ignored_role_ids: string[]
          kick_enabled: boolean
          last_sync_error: string | null
          last_synced_at: string | null
          silent: boolean
          timeout_enabled: boolean
          timeout_seconds: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_channel_id?: string | null
          allowed_guild_ids?: string[]
          allowed_invites?: string[]
          ban_enabled?: boolean
          ban_seconds?: number
          block_before_send?: boolean
          censor?: boolean
          created_at?: string
          custom_block_message?: string | null
          discord_rule_id?: string | null
          enabled?: boolean
          guild_id: string
          id?: string
          ignored_channel_ids?: string[]
          ignored_role_ids?: string[]
          kick_enabled?: boolean
          last_sync_error?: string | null
          last_synced_at?: string | null
          silent?: boolean
          timeout_enabled?: boolean
          timeout_seconds?: number
          updated_at?: string
        }
        Update: {
          alert_channel_id?: string | null
          allowed_guild_ids?: string[]
          allowed_invites?: string[]
          ban_enabled?: boolean
          ban_seconds?: number
          block_before_send?: boolean
          censor?: boolean
          created_at?: string
          custom_block_message?: string | null
          discord_rule_id?: string | null
          enabled?: boolean
          guild_id?: string
          id?: string
          ignored_channel_ids?: string[]
          ignored_role_ids?: string[]
          kick_enabled?: boolean
          last_sync_error?: string | null
          last_synced_at?: string | null
          silent?: boolean
          timeout_enabled?: boolean
          timeout_seconds?: number
          updated_at?: string
        }
        Relationships: []
      }
      discord_automod_link_filters: {
        Row: {
          alert_channel_id: string | null
          allowed_links: string[]
          ban_enabled: boolean
          ban_seconds: number
          block_before_send: boolean
          censor: boolean
          created_at: string
          custom_block_message: string | null
          discord_rule_id: string | null
          enabled: boolean
          guild_id: string
          ignored_channel_ids: string[]
          ignored_role_ids: string[]
          kick_enabled: boolean
          last_sync_error: string | null
          last_synced_at: string | null
          silent: boolean
          timeout_enabled: boolean
          timeout_seconds: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_channel_id?: string | null
          allowed_links?: string[]
          ban_enabled?: boolean
          ban_seconds?: number
          block_before_send?: boolean
          censor?: boolean
          created_at?: string
          custom_block_message?: string | null
          discord_rule_id?: string | null
          enabled?: boolean
          guild_id: string
          ignored_channel_ids?: string[]
          ignored_role_ids?: string[]
          kick_enabled?: boolean
          last_sync_error?: string | null
          last_synced_at?: string | null
          silent?: boolean
          timeout_enabled?: boolean
          timeout_seconds?: number
          updated_at?: string
        }
        Update: {
          alert_channel_id?: string | null
          allowed_links?: string[]
          ban_enabled?: boolean
          ban_seconds?: number
          block_before_send?: boolean
          censor?: boolean
          created_at?: string
          custom_block_message?: string | null
          discord_rule_id?: string | null
          enabled?: boolean
          guild_id?: string
          ignored_channel_ids?: string[]
          ignored_role_ids?: string[]
          kick_enabled?: boolean
          last_sync_error?: string | null
          last_synced_at?: string | null
          silent?: boolean
          timeout_enabled?: boolean
          timeout_seconds?: number
          updated_at?: string
        }
        Relationships: []
      }
      discord_automod_mention_filters: {
        Row: {
          alert_channel_id: string | null
          ban_enabled: boolean
          ban_seconds: number
          block_everyone: boolean
          block_here: boolean
          blocked_role_ids: string[]
          censor: boolean
          created_at: string
          custom_block_message: string | null
          delete_messages: boolean
          discord_rule_id: string | null
          enabled: boolean
          guild_id: string
          id: string
          ignored_channel_ids: string[]
          ignored_role_ids: string[]
          kick_enabled: boolean
          last_sync_error: string | null
          last_synced_at: string | null
          silent: boolean
          timeout_enabled: boolean
          timeout_seconds: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_channel_id?: string | null
          ban_enabled?: boolean
          ban_seconds?: number
          block_everyone?: boolean
          block_here?: boolean
          blocked_role_ids?: string[]
          censor?: boolean
          created_at?: string
          custom_block_message?: string | null
          delete_messages?: boolean
          discord_rule_id?: string | null
          enabled?: boolean
          guild_id: string
          id?: string
          ignored_channel_ids?: string[]
          ignored_role_ids?: string[]
          kick_enabled?: boolean
          last_sync_error?: string | null
          last_synced_at?: string | null
          silent?: boolean
          timeout_enabled?: boolean
          timeout_seconds?: number
          updated_at?: string
        }
        Update: {
          alert_channel_id?: string | null
          ban_enabled?: boolean
          ban_seconds?: number
          block_everyone?: boolean
          block_here?: boolean
          blocked_role_ids?: string[]
          censor?: boolean
          created_at?: string
          custom_block_message?: string | null
          delete_messages?: boolean
          discord_rule_id?: string | null
          enabled?: boolean
          guild_id?: string
          id?: string
          ignored_channel_ids?: string[]
          ignored_role_ids?: string[]
          kick_enabled?: boolean
          last_sync_error?: string | null
          last_synced_at?: string | null
          silent?: boolean
          timeout_enabled?: boolean
          timeout_seconds?: number
          updated_at?: string
        }
        Relationships: []
      }
      discord_automod_spam_filters: {
        Row: {
          alert_channel_id: string | null
          ban_enabled: boolean
          ban_seconds: number
          censor: boolean
          created_at: string
          custom_block_message: string | null
          delete_messages: boolean
          enabled: boolean
          guild_id: string
          id: string
          ignored_channel_ids: string[]
          ignored_role_ids: string[]
          interval_seconds: number
          kick_enabled: boolean
          last_sync_error: string | null
          last_synced_at: string | null
          message_limit: number
          silent: boolean
          timeout_enabled: boolean
          timeout_seconds: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          alert_channel_id?: string | null
          ban_enabled?: boolean
          ban_seconds?: number
          censor?: boolean
          created_at?: string
          custom_block_message?: string | null
          delete_messages?: boolean
          enabled?: boolean
          guild_id: string
          id?: string
          ignored_channel_ids?: string[]
          ignored_role_ids?: string[]
          interval_seconds?: number
          kick_enabled?: boolean
          last_sync_error?: string | null
          last_synced_at?: string | null
          message_limit?: number
          silent?: boolean
          timeout_enabled?: boolean
          timeout_seconds?: number
          updated_at?: string
        }
        Update: {
          alert_channel_id?: string | null
          ban_enabled?: boolean
          ban_seconds?: number
          censor?: boolean
          created_at?: string
          custom_block_message?: string | null
          delete_messages?: boolean
          enabled?: boolean
          guild_id?: string
          id?: string
          ignored_channel_ids?: string[]
          ignored_role_ids?: string[]
          interval_seconds?: number
          kick_enabled?: boolean
          last_sync_error?: string | null
          last_synced_at?: string | null
          message_limit?: number
          silent?: boolean
          timeout_enabled?: boolean
          timeout_seconds?: number
          updated_at?: string
        }
        Relationships: []
      }
      discord_automod_spam_seen: {
        Row: {
          channel_id: string
          created_at: string
          guild_id: string
          message_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          created_at?: string
          guild_id: string
          message_id: string
          user_id: string
        }
        Update: {
          channel_id?: string
          created_at?: string
          guild_id?: string
          message_id?: string
          user_id?: string
        }
        Relationships: []
      }
      discord_automod_word_filters: {
        Row: {
          alert_channel_id: string | null
          ban_enabled: boolean
          ban_seconds: number
          block_before_send: boolean
          censor: boolean
          created_at: string
          custom_block_message: string | null
          discord_rule_id: string | null
          enabled: boolean
          guild_id: string
          ignored_channel_ids: string[]
          ignored_role_ids: string[]
          kick_enabled: boolean
          last_sync_error: string | null
          last_synced_at: string | null
          silent: boolean
          timeout_enabled: boolean
          timeout_seconds: number
          updated_at: string
          words: string[]
        }
        ComputedFields: never
        Insert: {
          alert_channel_id?: string | null
          ban_enabled?: boolean
          ban_seconds?: number
          block_before_send?: boolean
          censor?: boolean
          created_at?: string
          custom_block_message?: string | null
          discord_rule_id?: string | null
          enabled?: boolean
          guild_id: string
          ignored_channel_ids?: string[]
          ignored_role_ids?: string[]
          kick_enabled?: boolean
          last_sync_error?: string | null
          last_synced_at?: string | null
          silent?: boolean
          timeout_enabled?: boolean
          timeout_seconds?: number
          updated_at?: string
          words?: string[]
        }
        Update: {
          alert_channel_id?: string | null
          ban_enabled?: boolean
          ban_seconds?: number
          block_before_send?: boolean
          censor?: boolean
          created_at?: string
          custom_block_message?: string | null
          discord_rule_id?: string | null
          enabled?: boolean
          guild_id?: string
          ignored_channel_ids?: string[]
          ignored_role_ids?: string[]
          kick_enabled?: boolean
          last_sync_error?: string | null
          last_synced_at?: string | null
          silent?: boolean
          timeout_enabled?: boolean
          timeout_seconds?: number
          updated_at?: string
          words?: string[]
        }
        Relationships: []
      }
      discord_button_actions: {
        Row: {
          action_type: string
          announcement_id: string | null
          created_at: string
          custom_id: string
          guild_id: string | null
          payload: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          action_type: string
          announcement_id?: string | null
          created_at?: string
          custom_id: string
          guild_id?: string | null
          payload?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          action_type?: string
          announcement_id?: string | null
          created_at?: string
          custom_id?: string
          guild_id?: string | null
          payload?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      discord_changelog_config: {
        Row: {
          channel_id: string | null
          channel_type: number | null
          enabled: boolean
          guild_id: string | null
          id: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_id?: string | null
          channel_type?: number | null
          enabled?: boolean
          guild_id?: string | null
          id?: number
          updated_at?: string
        }
        Update: {
          channel_id?: string | null
          channel_type?: number | null
          enabled?: boolean
          guild_id?: string | null
          id?: number
          updated_at?: string
        }
        Relationships: []
      }
      discord_changelog_posts: {
        Row: {
          channel_id: string | null
          message_id: string | null
          posted_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          channel_id?: string | null
          message_id?: string | null
          posted_at?: string
          version: string
        }
        Update: {
          channel_id?: string | null
          message_id?: string | null
          posted_at?: string
          version?: string
        }
        Relationships: []
      }
      discord_config: {
        Row: {
          application_id: string | null
          bot_avatar: string | null
          bot_name: string | null
          bot_token_encrypted: string | null
          bot_username: string | null
          id: number
          is_connected: boolean
          oauth_client_id: string | null
          oauth_client_secret_encrypted: string | null
          public_key: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          application_id?: string | null
          bot_avatar?: string | null
          bot_name?: string | null
          bot_token_encrypted?: string | null
          bot_username?: string | null
          id: number
          is_connected?: boolean
          oauth_client_id?: string | null
          oauth_client_secret_encrypted?: string | null
          public_key?: string | null
          updated_at?: string
        }
        Update: {
          application_id?: string | null
          bot_avatar?: string | null
          bot_name?: string | null
          bot_token_encrypted?: string | null
          bot_username?: string | null
          id?: number
          is_connected?: boolean
          oauth_client_id?: string | null
          oauth_client_secret_encrypted?: string | null
          public_key?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      discord_link_intents: {
        Row: {
          app_user_id: string
          consumed_at: string | null
          created_at: string
          expires_at: string
          id: string
          link_id: string | null
          pending_at: string | null
          pending_discord_id: string | null
          pending_payload: Json | null
          session_token_hash: string | null
        }
        ComputedFields: never
        Insert: {
          app_user_id: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          link_id?: string | null
          pending_at?: string | null
          pending_discord_id?: string | null
          pending_payload?: Json | null
          session_token_hash?: string | null
        }
        Update: {
          app_user_id?: string
          consumed_at?: string | null
          created_at?: string
          expires_at?: string
          id?: string
          link_id?: string | null
          pending_at?: string | null
          pending_discord_id?: string | null
          pending_payload?: Json | null
          session_token_hash?: string | null
        }
        Relationships: []
      }
      discord_login_states: {
        Row: {
          created_at: string
          state: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          state: string
        }
        Update: {
          created_at?: string
          state?: string
        }
        Relationships: []
      }
      discord_member_event_runs: {
        Row: {
          channel_id: string | null
          error: string | null
          event_type: string
          guild_id: string
          id: string
          member_id: string
          message_id: string | null
          sent_at: string
          status: string
        }
        ComputedFields: never
        Insert: {
          channel_id?: string | null
          error?: string | null
          event_type: string
          guild_id: string
          id?: string
          member_id: string
          message_id?: string | null
          sent_at?: string
          status: string
        }
        Update: {
          channel_id?: string | null
          error?: string | null
          event_type?: string
          guild_id?: string
          id?: string
          member_id?: string
          message_id?: string | null
          sent_at?: string
          status?: string
        }
        Relationships: []
      }
      discord_member_events_config: {
        Row: {
          created_at: string
          enabled: boolean
          guild_id: string
          guild_name: string | null
          join_channel_id: string | null
          join_components: NonNullable<Json>
          join_content: string | null
          join_embeds: NonNullable<Json>
          join_enabled: boolean
          last_error: string | null
          last_member_count: number | null
          last_polled_at: string | null
          leave_channel_id: string | null
          leave_components: NonNullable<Json>
          leave_content: string | null
          leave_embeds: NonNullable<Json>
          leave_enabled: boolean
          primed: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          guild_id: string
          guild_name?: string | null
          join_channel_id?: string | null
          join_components?: NonNullable<Json>
          join_content?: string | null
          join_embeds?: NonNullable<Json>
          join_enabled?: boolean
          last_error?: string | null
          last_member_count?: number | null
          last_polled_at?: string | null
          leave_channel_id?: string | null
          leave_components?: NonNullable<Json>
          leave_content?: string | null
          leave_embeds?: NonNullable<Json>
          leave_enabled?: boolean
          primed?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          guild_id?: string
          guild_name?: string | null
          join_channel_id?: string | null
          join_components?: NonNullable<Json>
          join_content?: string | null
          join_embeds?: NonNullable<Json>
          join_enabled?: boolean
          last_error?: string | null
          last_member_count?: number | null
          last_polled_at?: string | null
          leave_channel_id?: string | null
          leave_components?: NonNullable<Json>
          leave_content?: string | null
          leave_embeds?: NonNullable<Json>
          leave_enabled?: boolean
          primed?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      discord_member_snapshot: {
        Row: {
          global_name: string | null
          guild_id: string
          member_id: string
          seen_at: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          global_name?: string | null
          guild_id: string
          member_id: string
          seen_at?: string
          username?: string | null
        }
        Update: {
          global_name?: string | null
          guild_id?: string
          member_id?: string
          seen_at?: string
          username?: string | null
        }
        Relationships: []
      }
      discord_pending_unbans: {
        Row: {
          created_at: string
          guild_id: string
          id: string
          reason: string | null
          unban_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          guild_id: string
          id?: string
          reason?: string | null
          unban_at: string
          user_id: string
        }
        Update: {
          created_at?: string
          guild_id?: string
          id?: string
          reason?: string | null
          unban_at?: string
          user_id?: string
        }
        Relationships: []
      }
      discord_product_autopost_config: {
        Row: {
          channel_id: string | null
          channel_type: number | null
          enabled: boolean
          guild_id: string | null
          id: number
          support_button_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_id?: string | null
          channel_type?: number | null
          enabled?: boolean
          guild_id?: string | null
          id?: number
          support_button_id?: string | null
          updated_at?: string
        }
        Update: {
          channel_id?: string | null
          channel_type?: number | null
          enabled?: boolean
          guild_id?: string | null
          id?: number
          support_button_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      discord_product_autopost_posts: {
        Row: {
          channel_id: string | null
          message_id: string | null
          posted_at: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          channel_id?: string | null
          message_id?: string | null
          posted_at?: string
          product_id: string
        }
        Update: {
          channel_id?: string | null
          message_id?: string | null
          posted_at?: string
          product_id?: string
        }
        Relationships: []
      }
      discord_pull_job_items: {
        Row: {
          avatar: string | null
          discord_global_name: string | null
          discord_id: string
          discord_username: string | null
          error_message: string | null
          id: string
          job_id: string
          position: number
          processed_at: string | null
          status: string
          verified_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          avatar?: string | null
          discord_global_name?: string | null
          discord_id: string
          discord_username?: string | null
          error_message?: string | null
          id?: string
          job_id: string
          position?: number
          processed_at?: string | null
          status?: string
          verified_user_id?: string | null
        }
        Update: {
          avatar?: string | null
          discord_global_name?: string | null
          discord_id?: string
          discord_username?: string | null
          error_message?: string | null
          id?: string
          job_id?: string
          position?: number
          processed_at?: string | null
          status?: string
          verified_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "discord_pull_job_items_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "discord_pull_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discord_pull_job_items_verified_user_id_fkey"
            columns: ["verified_user_id"]
            isOneToOne: false
            referencedRelation: "discord_verified_users"
            referencedColumns: ["id"]
          },
        ]
      }
      discord_pull_jobs: {
        Row: {
          already_in_count: number
          created_at: string
          created_by: string | null
          delay_ms: number
          error: string | null
          fail_count: number
          finished_at: string | null
          guild_id: string
          guild_name: string | null
          id: string
          last_progress_at: string | null
          mode: string
          processed: number
          role_id: string | null
          role_name: string | null
          skipped_count: number
          started_at: string | null
          status: string
          success_count: number
          total: number
        }
        ComputedFields: never
        Insert: {
          already_in_count?: number
          created_at?: string
          created_by?: string | null
          delay_ms?: number
          error?: string | null
          fail_count?: number
          finished_at?: string | null
          guild_id: string
          guild_name?: string | null
          id?: string
          last_progress_at?: string | null
          mode?: string
          processed?: number
          role_id?: string | null
          role_name?: string | null
          skipped_count?: number
          started_at?: string | null
          status?: string
          success_count?: number
          total?: number
        }
        Update: {
          already_in_count?: number
          created_at?: string
          created_by?: string | null
          delay_ms?: number
          error?: string | null
          fail_count?: number
          finished_at?: string | null
          guild_id?: string
          guild_name?: string | null
          id?: string
          last_progress_at?: string | null
          mode?: string
          processed?: number
          role_id?: string | null
          role_name?: string | null
          skipped_count?: number
          started_at?: string | null
          status?: string
          success_count?: number
          total?: number
        }
        Relationships: [
          {
            foreignKeyName: "discord_pull_jobs_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      discord_stats_channels: {
        Row: {
          channel_id: string
          channel_type: string
          created_at: string
          enabled: boolean
          guild_id: string
          guild_name: string | null
          id: string
          last_error: string | null
          last_rendered_name: string | null
          last_updated_at: string | null
          last_value: number | null
          name_template: string
          parent_id: string | null
          sort_order: number
          stat_type: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          channel_type: string
          created_at?: string
          enabled?: boolean
          guild_id: string
          guild_name?: string | null
          id?: string
          last_error?: string | null
          last_rendered_name?: string | null
          last_updated_at?: string | null
          last_value?: number | null
          name_template?: string
          parent_id?: string | null
          sort_order?: number
          stat_type: string
          updated_at?: string
        }
        Update: {
          channel_id?: string
          channel_type?: string
          created_at?: string
          enabled?: boolean
          guild_id?: string
          guild_name?: string | null
          id?: string
          last_error?: string | null
          last_rendered_name?: string | null
          last_updated_at?: string | null
          last_value?: number | null
          name_template?: string
          parent_id?: string | null
          sort_order?: number
          stat_type?: string
          updated_at?: string
        }
        Relationships: []
      }
      discord_ticket_buttons: {
        Row: {
          allowed_role_ids: string[]
          channel_prefix: string
          created_at: string
          emoji: string | null
          id: string
          label: string
          panel_id: string
          position: number
          required_role_ids: string[]
          style: number
          updated_at: string
          welcome_message: string
        }
        ComputedFields: never
        Insert: {
          allowed_role_ids?: string[]
          channel_prefix?: string
          created_at?: string
          emoji?: string | null
          id?: string
          label?: string
          panel_id: string
          position?: number
          required_role_ids?: string[]
          style?: number
          updated_at?: string
          welcome_message?: string
        }
        Update: {
          allowed_role_ids?: string[]
          channel_prefix?: string
          created_at?: string
          emoji?: string | null
          id?: string
          label?: string
          panel_id?: string
          position?: number
          required_role_ids?: string[]
          style?: number
          updated_at?: string
          welcome_message?: string
        }
        Relationships: [
          {
            foreignKeyName: "discord_ticket_buttons_panel_id_fkey"
            columns: ["panel_id"]
            isOneToOne: false
            referencedRelation: "discord_ticket_panels"
            referencedColumns: ["id"]
          },
        ]
      }
      discord_ticket_messages: {
        Row: {
          attachments: NonNullable<Json>
          author_avatar_url: string | null
          author_discord_id: string | null
          author_is_bot: boolean
          author_username: string | null
          content: string | null
          created_at: string
          discord_message_id: string
          embeds: NonNullable<Json>
          id: string
          message_created_at: string | null
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          attachments?: NonNullable<Json>
          author_avatar_url?: string | null
          author_discord_id?: string | null
          author_is_bot?: boolean
          author_username?: string | null
          content?: string | null
          created_at?: string
          discord_message_id: string
          embeds?: NonNullable<Json>
          id?: string
          message_created_at?: string | null
          ticket_id: string
        }
        Update: {
          attachments?: NonNullable<Json>
          author_avatar_url?: string | null
          author_discord_id?: string | null
          author_is_bot?: boolean
          author_username?: string | null
          content?: string | null
          created_at?: string
          discord_message_id?: string
          embeds?: NonNullable<Json>
          id?: string
          message_created_at?: string | null
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "discord_ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "discord_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      discord_ticket_panels: {
        Row: {
          category_id: string | null
          channel_id: string | null
          color: number
          created_at: string
          description: string
          enabled: boolean
          guild_id: string
          id: string
          last_error: string | null
          last_published_at: string | null
          log_channel_id: string | null
          message_id: string | null
          name: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_id?: string | null
          channel_id?: string | null
          color?: number
          created_at?: string
          description?: string
          enabled?: boolean
          guild_id: string
          id?: string
          last_error?: string | null
          last_published_at?: string | null
          log_channel_id?: string | null
          message_id?: string | null
          name?: string
          title?: string
          updated_at?: string
        }
        Update: {
          category_id?: string | null
          channel_id?: string | null
          color?: number
          created_at?: string
          description?: string
          enabled?: boolean
          guild_id?: string
          id?: string
          last_error?: string | null
          last_published_at?: string | null
          log_channel_id?: string | null
          message_id?: string | null
          name?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      discord_tickets: {
        Row: {
          button_id: string | null
          button_label: string | null
          channel_id: string
          channel_name: string | null
          closed_at: string | null
          closed_by_discord_id: string | null
          closed_by_username: string | null
          created_at: string
          creator_avatar_url: string | null
          creator_discord_id: string
          creator_username: string | null
          guild_id: string
          id: string
          last_synced_at: string | null
          last_synced_message_id: string | null
          opened_at: string
          panel_id: string | null
          panel_name: string | null
          pinned_message_id: string | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          button_id?: string | null
          button_label?: string | null
          channel_id: string
          channel_name?: string | null
          closed_at?: string | null
          closed_by_discord_id?: string | null
          closed_by_username?: string | null
          created_at?: string
          creator_avatar_url?: string | null
          creator_discord_id: string
          creator_username?: string | null
          guild_id: string
          id?: string
          last_synced_at?: string | null
          last_synced_message_id?: string | null
          opened_at?: string
          panel_id?: string | null
          panel_name?: string | null
          pinned_message_id?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          button_id?: string | null
          button_label?: string | null
          channel_id?: string
          channel_name?: string | null
          closed_at?: string | null
          closed_by_discord_id?: string | null
          closed_by_username?: string | null
          created_at?: string
          creator_avatar_url?: string | null
          creator_discord_id?: string
          creator_username?: string | null
          guild_id?: string
          id?: string
          last_synced_at?: string | null
          last_synced_message_id?: string | null
          opened_at?: string
          panel_id?: string | null
          panel_name?: string | null
          pinned_message_id?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "discord_tickets_button_id_fkey"
            columns: ["button_id"]
            isOneToOne: false
            referencedRelation: "discord_ticket_buttons"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discord_tickets_panel_id_fkey"
            columns: ["panel_id"]
            isOneToOne: false
            referencedRelation: "discord_ticket_panels"
            referencedColumns: ["id"]
          },
        ]
      }
      discord_verification_links: {
        Row: {
          created_at: string
          created_by: string | null
          embed_config: NonNullable<Json>
          expires_at: string | null
          guild_id: string
          guild_name: string | null
          id: string
          is_active: boolean
          is_login_verifier: boolean
          label: string | null
          last_used_at: string | null
          max_uses: number | null
          role_id: string | null
          role_name: string | null
          token: string
          uses_count: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          embed_config?: NonNullable<Json>
          expires_at?: string | null
          guild_id: string
          guild_name?: string | null
          id?: string
          is_active?: boolean
          is_login_verifier?: boolean
          label?: string | null
          last_used_at?: string | null
          max_uses?: number | null
          role_id?: string | null
          role_name?: string | null
          token: string
          uses_count?: number
        }
        Update: {
          created_at?: string
          created_by?: string | null
          embed_config?: NonNullable<Json>
          expires_at?: string | null
          guild_id?: string
          guild_name?: string | null
          id?: string
          is_active?: boolean
          is_login_verifier?: boolean
          label?: string | null
          last_used_at?: string | null
          max_uses?: number | null
          role_id?: string | null
          role_name?: string | null
          token?: string
          uses_count?: number
        }
        Relationships: []
      }
      discord_verification_uses: {
        Row: {
          accept_language: string | null
          country: string | null
          error_message: string | null
          guild_id: string
          guild_name: string | null
          id: string
          ip_encrypted: string | null
          joined_at: string
          link_id: string | null
          role_id: string | null
          role_name: string | null
          success: boolean
          user_agent: string | null
          verified_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          accept_language?: string | null
          country?: string | null
          error_message?: string | null
          guild_id: string
          guild_name?: string | null
          id?: string
          ip_encrypted?: string | null
          joined_at?: string
          link_id?: string | null
          role_id?: string | null
          role_name?: string | null
          success?: boolean
          user_agent?: string | null
          verified_user_id?: string | null
        }
        Update: {
          accept_language?: string | null
          country?: string | null
          error_message?: string | null
          guild_id?: string
          guild_name?: string | null
          id?: string
          ip_encrypted?: string | null
          joined_at?: string
          link_id?: string | null
          role_id?: string | null
          role_name?: string | null
          success?: boolean
          user_agent?: string | null
          verified_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "discord_verification_uses_link_id_fkey"
            columns: ["link_id"]
            isOneToOne: false
            referencedRelation: "discord_verification_links"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "discord_verification_uses_verified_user_id_fkey"
            columns: ["verified_user_id"]
            isOneToOne: false
            referencedRelation: "discord_verified_users"
            referencedColumns: ["id"]
          },
        ]
      }
      discord_verified_users: {
        Row: {
          access_token_encrypted: string | null
          app_user_id: string | null
          avatar: string | null
          ban_reason: string | null
          ban_until: string | null
          banned_at: string | null
          discord_global_name: string | null
          discord_id: string
          discord_username: string | null
          email: string | null
          first_verified_at: string
          id: string
          is_banned: boolean
          last_accept_language: string | null
          last_country: string | null
          last_ip: string | null
          last_ip_at: string | null
          last_user_agent: string | null
          last_verified_at: string
          refresh_token_encrypted: string | null
          scopes: string | null
          token_expires_at: string | null
        }
        ComputedFields: never
        Insert: {
          access_token_encrypted?: string | null
          app_user_id?: string | null
          avatar?: string | null
          ban_reason?: string | null
          ban_until?: string | null
          banned_at?: string | null
          discord_global_name?: string | null
          discord_id: string
          discord_username?: string | null
          email?: string | null
          first_verified_at?: string
          id?: string
          is_banned?: boolean
          last_accept_language?: string | null
          last_country?: string | null
          last_ip?: string | null
          last_ip_at?: string | null
          last_user_agent?: string | null
          last_verified_at?: string
          refresh_token_encrypted?: string | null
          scopes?: string | null
          token_expires_at?: string | null
        }
        Update: {
          access_token_encrypted?: string | null
          app_user_id?: string | null
          avatar?: string | null
          ban_reason?: string | null
          ban_until?: string | null
          banned_at?: string | null
          discord_global_name?: string | null
          discord_id?: string
          discord_username?: string | null
          email?: string | null
          first_verified_at?: string
          id?: string
          is_banned?: boolean
          last_accept_language?: string | null
          last_country?: string | null
          last_ip?: string | null
          last_ip_at?: string | null
          last_user_agent?: string | null
          last_verified_at?: string
          refresh_token_encrypted?: string | null
          scopes?: string | null
          token_expires_at?: string | null
        }
        Relationships: []
      }
      discord_voice_hubs: {
        Row: {
          allow_kick: boolean
          allow_limit_change: boolean
          allow_lock: boolean
          allow_rename: boolean
          category_id: string | null
          created_at: string
          default_bitrate: number
          default_name_template: string
          default_user_limit: number
          delete_when_empty: boolean
          enabled: boolean
          guild_id: string
          guild_name: string | null
          hub_channel_id: string | null
          id: string
          updated_at: string
          webhook_secret: string
        }
        ComputedFields: never
        Insert: {
          allow_kick?: boolean
          allow_limit_change?: boolean
          allow_lock?: boolean
          allow_rename?: boolean
          category_id?: string | null
          created_at?: string
          default_bitrate?: number
          default_name_template?: string
          default_user_limit?: number
          delete_when_empty?: boolean
          enabled?: boolean
          guild_id: string
          guild_name?: string | null
          hub_channel_id?: string | null
          id?: string
          updated_at?: string
          webhook_secret?: string
        }
        Update: {
          allow_kick?: boolean
          allow_limit_change?: boolean
          allow_lock?: boolean
          allow_rename?: boolean
          category_id?: string | null
          created_at?: string
          default_bitrate?: number
          default_name_template?: string
          default_user_limit?: number
          delete_when_empty?: boolean
          enabled?: boolean
          guild_id?: string
          guild_name?: string | null
          hub_channel_id?: string | null
          id?: string
          updated_at?: string
          webhook_secret?: string
        }
        Relationships: []
      }
      discord_voice_temp_channels: {
        Row: {
          channel_id: string
          channel_name: string | null
          created_at: string
          guild_id: string
          hub_id: string | null
          id: string
          locked: boolean
          owner_discord_id: string
          owner_username: string | null
        }
        ComputedFields: never
        Insert: {
          channel_id: string
          channel_name?: string | null
          created_at?: string
          guild_id: string
          hub_id?: string | null
          id?: string
          locked?: boolean
          owner_discord_id: string
          owner_username?: string | null
        }
        Update: {
          channel_id?: string
          channel_name?: string | null
          created_at?: string
          guild_id?: string
          hub_id?: string | null
          id?: string
          locked?: boolean
          owner_discord_id?: string
          owner_username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "discord_voice_temp_channels_hub_id_fkey"
            columns: ["hub_id"]
            isOneToOne: false
            referencedRelation: "discord_voice_hubs"
            referencedColumns: ["id"]
          },
        ]
      }
      eth_invoices: {
        Row: {
          amount_eur: number
          confirmations: number
          confirmed_at: string | null
          created_at: string
          credited_at: string | null
          derivation_index: number
          eth_address: string
          eth_amount: string
          expires_at: string
          id: string
          pending_order_id: string | null
          status: string
          txid: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_eur: number
          confirmations?: number
          confirmed_at?: string | null
          created_at?: string
          credited_at?: string | null
          derivation_index: number
          eth_address: string
          eth_amount?: string
          expires_at?: string
          id?: string
          pending_order_id?: string | null
          status?: string
          txid?: string | null
          user_id: string
        }
        Update: {
          amount_eur?: number
          confirmations?: number
          confirmed_at?: string | null
          created_at?: string
          credited_at?: string | null
          derivation_index?: number
          eth_address?: string
          eth_amount?: string
          expires_at?: string
          id?: string
          pending_order_id?: string | null
          status?: string
          txid?: string | null
          user_id?: string
        }
        Relationships: []
      }
      eth_withdrawals: {
        Row: {
          admin_user_id: string
          admin_username: string
          created_at: string
          destination: string
          id: string
          results: NonNullable<Json>
          success_count: number
          total_sent_eth: string
          tx_count: number
        }
        ComputedFields: never
        Insert: {
          admin_user_id: string
          admin_username: string
          created_at?: string
          destination: string
          id?: string
          results?: NonNullable<Json>
          success_count?: number
          total_sent_eth?: string
          tx_count?: number
        }
        Update: {
          admin_user_id?: string
          admin_username?: string
          created_at?: string
          destination?: string
          id?: string
          results?: NonNullable<Json>
          success_count?: number
          total_sent_eth?: string
          tx_count?: number
        }
        Relationships: []
      }
      ethereum_wallet: {
        Row: {
          address: string | null
          created_at: string
          id: number
          next_derivation_index: number
          private_key_encrypted: string | null
          public_key: string | null
          seed_encrypted: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          id?: number
          next_derivation_index?: number
          private_key_encrypted?: string | null
          public_key?: string | null
          seed_encrypted?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          id?: number
          next_derivation_index?: number
          private_key_encrypted?: string | null
          public_key?: string | null
          seed_encrypted?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      faq_items: {
        Row: {
          answer: string
          created_at: string
          id: string
          question: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          answer: string
          created_at?: string
          id?: string
          question: string
          sort_order?: number
        }
        Update: {
          answer?: string
          created_at?: string
          id?: string
          question?: string
          sort_order?: number
        }
        Relationships: []
      }
      farms: {
        Row: {
          created_at: string
          id: string
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          sort_order?: number
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          sort_order?: number
        }
        Relationships: []
      }
      gift_items: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          points_cost: number
          product_id: string
          sort_order: number
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          points_cost: number
          product_id: string
          sort_order?: number
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          points_cost?: number
          product_id?: string
          sort_order?: number
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gift_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gift_items_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "product_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      gift_redemptions: {
        Row: {
          admin_note: string | null
          claimed_at: string | null
          created_at: string
          gift_item_id: string | null
          id: string
          lottery_prize_id: string | null
          points_spent: number
          product_id: string | null
          product_name: string | null
          status: string
          updated_at: string
          user_id: string
          variant_id: string | null
          variant_label: string | null
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          claimed_at?: string | null
          created_at?: string
          gift_item_id?: string | null
          id?: string
          lottery_prize_id?: string | null
          points_spent: number
          product_id?: string | null
          product_name?: string | null
          status?: string
          updated_at?: string
          user_id: string
          variant_id?: string | null
          variant_label?: string | null
        }
        Update: {
          admin_note?: string | null
          claimed_at?: string | null
          created_at?: string
          gift_item_id?: string | null
          id?: string
          lottery_prize_id?: string | null
          points_spent?: number
          product_id?: string | null
          product_name?: string | null
          status?: string
          updated_at?: string
          user_id?: string
          variant_id?: string | null
          variant_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "gift_redemptions_gift_item_id_fkey"
            columns: ["gift_item_id"]
            isOneToOne: false
            referencedRelation: "gift_items"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "gift_redemptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      group_message_reactions: {
        Row: {
          created_at: string
          emoji: string
          encrypted_username: string
          id: string
          message_id: string
          user_key: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji: string
          encrypted_username: string
          id?: string
          message_id: string
          user_key: string
        }
        Update: {
          created_at?: string
          emoji?: string
          encrypted_username?: string
          id?: string
          message_id?: string
          user_key?: string
        }
        Relationships: []
      }
      group_messages: {
        Row: {
          created_at: string
          encrypted_content: string
          encrypted_username: string
          id: string
          media_group_id: string | null
          message_type: string
          reply_to_content: string | null
          reply_to_id: string | null
          reply_to_username: string | null
          source: string
          telegram_chat_id: number | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          encrypted_content: string
          encrypted_username: string
          id?: string
          media_group_id?: string | null
          message_type?: string
          reply_to_content?: string | null
          reply_to_id?: string | null
          reply_to_username?: string | null
          source?: string
          telegram_chat_id?: number | null
          user_id?: string | null
        }
        Update: {
          created_at?: string
          encrypted_content?: string
          encrypted_username?: string
          id?: string
          media_group_id?: string | null
          message_type?: string
          reply_to_content?: string | null
          reply_to_id?: string | null
          reply_to_username?: string | null
          source?: string
          telegram_chat_id?: number | null
          user_id?: string | null
        }
        Relationships: []
      }
      invoices: {
        Row: {
          amount_eur: number
          btc_address: string
          btc_amount: string
          confirmations: number
          confirmed_at: string | null
          created_at: string
          credited_at: string | null
          derivation_index: number
          expires_at: string
          id: string
          pending_order_id: string | null
          status: string
          txid: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_eur: number
          btc_address: string
          btc_amount?: string
          confirmations?: number
          confirmed_at?: string | null
          created_at?: string
          credited_at?: string | null
          derivation_index: number
          expires_at?: string
          id?: string
          pending_order_id?: string | null
          status?: string
          txid?: string | null
          user_id: string
        }
        Update: {
          amount_eur?: number
          btc_address?: string
          btc_amount?: string
          confirmations?: number
          confirmed_at?: string | null
          created_at?: string
          credited_at?: string | null
          derivation_index?: number
          expires_at?: string
          id?: string
          pending_order_id?: string | null
          status?: string
          txid?: string | null
          user_id?: string
        }
        Relationships: []
      }
      key_delivery_dismissals: {
        Row: {
          created_at: string
          order_id: string
          order_item_id: string
          reason: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          order_id: string
          order_item_id: string
          reason?: string | null
        }
        Update: {
          created_at?: string
          order_id?: string
          order_item_id?: string
          reason?: string | null
        }
        Relationships: []
      }
      key_pack_variants: {
        Row: {
          created_at: string
          id: string
          label: string
          low_stock_threshold: number
          pack_id: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          label: string
          low_stock_threshold?: number
          pack_id: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          label?: string
          low_stock_threshold?: number
          pack_id?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "key_pack_variants_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "key_packs"
            referencedColumns: ["id"]
          },
        ]
      }
      key_packs: {
        Row: {
          created_at: string
          description: string | null
          id: string
          is_active: boolean
          sort_order: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          id?: string
          is_active?: boolean
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      key_variant_links: {
        Row: {
          created_at: string
          id: string
          key_variant_id: string
          keys_per_unit: number
          product_id: string
          variant_label: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          key_variant_id: string
          keys_per_unit?: number
          product_id: string
          variant_label?: string
        }
        Update: {
          created_at?: string
          id?: string
          key_variant_id?: string
          keys_per_unit?: number
          product_id?: string
          variant_label?: string
        }
        Relationships: [
          {
            foreignKeyName: "key_variant_links_key_variant_id_fkey"
            columns: ["key_variant_id"]
            isOneToOne: false
            referencedRelation: "key_pack_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "key_variant_links_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      kinguin_orders: {
        Row: {
          amount_eur: number | null
          created_at: string
          id: string
          kinguin_order_id: string | null
          order_item_id: string | null
          raw: Json | null
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_eur?: number | null
          created_at?: string
          id?: string
          kinguin_order_id?: string | null
          order_item_id?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
        }
        Update: {
          amount_eur?: number | null
          created_at?: string
          id?: string
          kinguin_order_id?: string | null
          order_item_id?: string | null
          raw?: Json | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "kinguin_orders_order_item_id_fkey"
            columns: ["order_item_id"]
            isOneToOne: false
            referencedRelation: "order_items"
            referencedColumns: ["id"]
          },
        ]
      }
      kit_schema_locks: {
        Row: {
          filename: string
          lock_expires_at: string
          owner_token: string
          started_at: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          filename: string
          lock_expires_at: string
          owner_token: string
          started_at?: string
          updated_at?: string
        }
        Update: {
          filename?: string
          lock_expires_at?: string
          owner_token?: string
          started_at?: string
          updated_at?: string
        }
        Relationships: []
      }
      litecoin_wallet: {
        Row: {
          address: string | null
          created_at: string
          id: number
          next_derivation_index: number
          private_key_encrypted: string | null
          public_key: string | null
          seed_encrypted: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          id?: number
          next_derivation_index?: number
          private_key_encrypted?: string | null
          public_key?: string | null
          seed_encrypted?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          id?: number
          next_derivation_index?: number
          private_key_encrypted?: string | null
          public_key?: string | null
          seed_encrypted?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      lottery_giveaways: {
        Row: {
          created_at: string
          description: string | null
          draw_seed: string | null
          drawn_at: string | null
          ends_at: string
          id: string
          image_url: string | null
          is_active: boolean
          starts_at: string
          status: string
          ticket_cost_points: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string | null
          draw_seed?: string | null
          drawn_at?: string | null
          ends_at: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          starts_at?: string
          status?: string
          ticket_cost_points?: number
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          description?: string | null
          draw_seed?: string | null
          drawn_at?: string | null
          ends_at?: string
          id?: string
          image_url?: string | null
          is_active?: boolean
          starts_at?: string
          status?: string
          ticket_cost_points?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      lottery_prizes: {
        Row: {
          created_at: string
          giveaway_id: string
          id: string
          product_id: string
          sort_order: number
          updated_at: string
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          giveaway_id: string
          id?: string
          product_id: string
          sort_order?: number
          updated_at?: string
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          giveaway_id?: string
          id?: string
          product_id?: string
          sort_order?: number
          updated_at?: string
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "lottery_prizes_giveaway_id_fkey"
            columns: ["giveaway_id"]
            isOneToOne: false
            referencedRelation: "lottery_giveaways"
            referencedColumns: ["id"]
          },
        ]
      }
      lottery_tickets: {
        Row: {
          created_at: string
          giveaway_id: string
          id: string
          points_spent: number
          tickets: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          giveaway_id: string
          id?: string
          points_spent: number
          tickets: number
          user_id: string
        }
        Update: {
          created_at?: string
          giveaway_id?: string
          id?: string
          points_spent?: number
          tickets?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lottery_tickets_giveaway_id_fkey"
            columns: ["giveaway_id"]
            isOneToOne: false
            referencedRelation: "lottery_giveaways"
            referencedColumns: ["id"]
          },
        ]
      }
      lottery_winners: {
        Row: {
          created_at: string
          giveaway_id: string
          id: string
          prize_id: string
          redemption_id: string | null
          tickets_held: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          giveaway_id: string
          id?: string
          prize_id: string
          redemption_id?: string | null
          tickets_held?: number
          user_id: string
        }
        Update: {
          created_at?: string
          giveaway_id?: string
          id?: string
          prize_id?: string
          redemption_id?: string | null
          tickets_held?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "lottery_winners_giveaway_id_fkey"
            columns: ["giveaway_id"]
            isOneToOne: false
            referencedRelation: "lottery_giveaways"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "lottery_winners_prize_id_fkey"
            columns: ["prize_id"]
            isOneToOne: false
            referencedRelation: "lottery_prizes"
            referencedColumns: ["id"]
          },
        ]
      }
      ltc_invoices: {
        Row: {
          amount_eur: number
          confirmations: number
          confirmed_at: string | null
          created_at: string
          credited_at: string | null
          derivation_index: number
          expires_at: string
          id: string
          ltc_address: string
          ltc_amount: string
          pending_order_id: string | null
          status: string
          txid: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_eur: number
          confirmations?: number
          confirmed_at?: string | null
          created_at?: string
          credited_at?: string | null
          derivation_index: number
          expires_at?: string
          id?: string
          ltc_address: string
          ltc_amount?: string
          pending_order_id?: string | null
          status?: string
          txid?: string | null
          user_id: string
        }
        Update: {
          amount_eur?: number
          confirmations?: number
          confirmed_at?: string | null
          created_at?: string
          credited_at?: string | null
          derivation_index?: number
          expires_at?: string
          id?: string
          ltc_address?: string
          ltc_amount?: string
          pending_order_id?: string | null
          status?: string
          txid?: string | null
          user_id?: string
        }
        Relationships: []
      }
      mcp_audit_log: {
        Row: {
          action: string
          actor_email: string
          created_at: string
          id: string
          ip: string | null
          target: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_email: string
          created_at?: string
          id?: string
          ip?: string | null
          target?: string | null
        }
        Update: {
          action?: string
          actor_email?: string
          created_at?: string
          id?: string
          ip?: string | null
          target?: string | null
        }
        Relationships: []
      }
      mcp_oauth_admins: {
        Row: {
          created_at: string
          email: string
          id: string
          note: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          id?: string
          note?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          note?: string | null
        }
        Relationships: []
      }
      mcp_tool_settings: {
        Row: {
          enabled: boolean
          tool_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          tool_name: string
          updated_at?: string
        }
        Update: {
          enabled?: boolean
          tool_name?: string
          updated_at?: string
        }
        Relationships: []
      }
      media_album_items: {
        Row: {
          added_at: string
          album_id: string
          bucket: string
          id: string
          path: string
        }
        ComputedFields: never
        Insert: {
          added_at?: string
          album_id: string
          bucket: string
          id?: string
          path: string
        }
        Update: {
          added_at?: string
          album_id?: string
          bucket?: string
          id?: string
          path?: string
        }
        Relationships: [
          {
            foreignKeyName: "media_album_items_album_id_fkey"
            columns: ["album_id"]
            isOneToOne: false
            referencedRelation: "media_albums"
            referencedColumns: ["id"]
          },
        ]
      }
      media_albums: {
        Row: {
          cover_bucket: string | null
          cover_path: string | null
          created_at: string
          description: string | null
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cover_bucket?: string | null
          cover_path?: string | null
          created_at?: string
          description?: string | null
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          cover_bucket?: string | null
          cover_path?: string | null
          created_at?: string
          description?: string | null
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      media_metadata: {
        Row: {
          bucket: string
          created_at: string
          description: string | null
          path: string
          tags: string[]
          title: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bucket: string
          created_at?: string
          description?: string | null
          path: string
          tags?: string[]
          title?: string | null
          updated_at?: string
        }
        Update: {
          bucket?: string
          created_at?: string
          description?: string | null
          path?: string
          tags?: string[]
          title?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      meetup_order_forms: {
        Row: {
          form_fields: NonNullable<Json>
          is_active: boolean
          product_type: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          form_fields?: NonNullable<Json>
          is_active?: boolean
          product_type: string
          title?: string
          updated_at?: string
        }
        Update: {
          form_fields?: NonNullable<Json>
          is_active?: boolean
          product_type?: string
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      nav_menus: {
        Row: {
          created_at: string
          id: string
          is_default: boolean
          items: NonNullable<Json>
          name: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_default?: boolean
          items?: NonNullable<Json>
          name: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          is_default?: boolean
          items?: NonNullable<Json>
          name?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      order_items: {
        Row: {
          bitrefill_delivery: Json | null
          bitrefill_invoice_id: string | null
          bitrefill_order_id: string | null
          bitrefill_status: string | null
          created_at: string
          id: string
          kinguin_delivery: Json | null
          kinguin_order_id: string | null
          kinguin_status: string | null
          order_id: string
          price: number
          product_id: string
          product_name: string
          quantity: number
          reseller_markup_percent: number | null
          reseller_source_id: string | null
          reseller_source_label: string | null
          reseller_supplier_name: string | null
          reseller_unit_cost_eur: number | null
          variant_label: string | null
        }
        ComputedFields: never
        Insert: {
          bitrefill_delivery?: Json | null
          bitrefill_invoice_id?: string | null
          bitrefill_order_id?: string | null
          bitrefill_status?: string | null
          created_at?: string
          id?: string
          kinguin_delivery?: Json | null
          kinguin_order_id?: string | null
          kinguin_status?: string | null
          order_id: string
          price?: number
          product_id: string
          product_name: string
          quantity?: number
          reseller_markup_percent?: number | null
          reseller_source_id?: string | null
          reseller_source_label?: string | null
          reseller_supplier_name?: string | null
          reseller_unit_cost_eur?: number | null
          variant_label?: string | null
        }
        Update: {
          bitrefill_delivery?: Json | null
          bitrefill_invoice_id?: string | null
          bitrefill_order_id?: string | null
          bitrefill_status?: string | null
          created_at?: string
          id?: string
          kinguin_delivery?: Json | null
          kinguin_order_id?: string | null
          kinguin_status?: string | null
          order_id?: string
          price?: number
          product_id?: string
          product_name?: string
          quantity?: number
          reseller_markup_percent?: number | null
          reseller_source_id?: string | null
          reseller_source_label?: string | null
          reseller_supplier_name?: string | null
          reseller_unit_cost_eur?: number | null
          variant_label?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      order_shipping_fields: {
        Row: {
          created_at: string
          encrypted_value: string
          field_label: string
          id: string
          order_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          encrypted_value: string
          field_label: string
          id?: string
          order_id: string
        }
        Update: {
          created_at?: string
          encrypted_value?: string
          field_label?: string
          id?: string
          order_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "order_shipping_fields_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      orders: {
        Row: {
          archived_at: string | null
          created_at: string
          id: string
          payment_method: string
          paypal_ff_payer_email: string | null
          paypal_ff_payer_name: string | null
          paypal_ff_transaction_id: string | null
          paypal_ff_verified_at: string | null
          paypal_ff_verified_via: string | null
          status: string
          total: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          id?: string
          payment_method?: string
          paypal_ff_payer_email?: string | null
          paypal_ff_payer_name?: string | null
          paypal_ff_transaction_id?: string | null
          paypal_ff_verified_at?: string | null
          paypal_ff_verified_via?: string | null
          status?: string
          total?: number
          user_id: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          id?: string
          payment_method?: string
          paypal_ff_payer_email?: string | null
          paypal_ff_payer_name?: string | null
          paypal_ff_transaction_id?: string | null
          paypal_ff_verified_at?: string | null
          paypal_ff_verified_via?: string | null
          status?: string
          total?: number
          user_id?: string
        }
        Relationships: []
      }
      payment_methods: {
        Row: {
          code: string
          created_at: string
          id: string
          is_enabled: boolean
          label: string
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          code: string
          created_at?: string
          id?: string
          is_enabled?: boolean
          label: string
          sort_order?: number
          updated_at?: string
        }
        Update: {
          code?: string
          created_at?: string
          id?: string
          is_enabled?: boolean
          label?: string
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      paypal_ff_payment_attempts: {
        Row: {
          amount_eur: number
          created_at: string
          id: string
          normalized_transaction_id: string
          order_id: string | null
          payer_email: string | null
          payer_name: string | null
          reason: string | null
          status: string
          transaction_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_eur: number
          created_at?: string
          id?: string
          normalized_transaction_id: string
          order_id?: string | null
          payer_email?: string | null
          payer_name?: string | null
          reason?: string | null
          status?: string
          transaction_id: string
          user_id: string
        }
        Update: {
          amount_eur?: number
          created_at?: string
          id?: string
          normalized_transaction_id?: string
          order_id?: string | null
          payer_email?: string | null
          payer_name?: string | null
          reason?: string | null
          status?: string
          transaction_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "paypal_ff_payment_attempts_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "orders"
            referencedColumns: ["id"]
          },
        ]
      }
      paypal_ff_settings: {
        Row: {
          created_at: string
          id: number
          instructions: string | null
          ipn_only: boolean
          is_active: boolean
          max_amount: number
          min_amount: number
          paypal_email: string | null
          sandbox: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: number
          instructions?: string | null
          ipn_only?: boolean
          is_active?: boolean
          max_amount?: number
          min_amount?: number
          paypal_email?: string | null
          sandbox?: boolean
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: number
          instructions?: string | null
          ipn_only?: boolean
          is_active?: boolean
          max_amount?: number
          min_amount?: number
          paypal_email?: string | null
          sandbox?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      paypal_ff_used_transaction_ids: {
        Row: {
          amount_eur: number | null
          created_at: string
          first_order_id: string | null
          first_user_id: string | null
          normalized_transaction_id: string
          original_transaction_id: string
          source: string
        }
        ComputedFields: never
        Insert: {
          amount_eur?: number | null
          created_at?: string
          first_order_id?: string | null
          first_user_id?: string | null
          normalized_transaction_id: string
          original_transaction_id: string
          source?: string
        }
        Update: {
          amount_eur?: number | null
          created_at?: string
          first_order_id?: string | null
          first_user_id?: string | null
          normalized_transaction_id?: string
          original_transaction_id?: string
          source?: string
        }
        Relationships: []
      }
      paypal_ipn_logs: {
        Row: {
          created_at: string
          custom: string | null
          id: string
          matched_order_id: string | null
          mc_currency: string | null
          mc_gross: number | null
          memo: string | null
          normalized_txn_id: string | null
          parent_txn_id: string | null
          payer_email: string | null
          payment_date: string | null
          payment_status: string | null
          raw_payload: Json | null
          reason: string | null
          receiver_email: string | null
          source_ip: string | null
          txn_id: string | null
          txn_type: string | null
          verification_result: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          custom?: string | null
          id?: string
          matched_order_id?: string | null
          mc_currency?: string | null
          mc_gross?: number | null
          memo?: string | null
          normalized_txn_id?: string | null
          parent_txn_id?: string | null
          payer_email?: string | null
          payment_date?: string | null
          payment_status?: string | null
          raw_payload?: Json | null
          reason?: string | null
          receiver_email?: string | null
          source_ip?: string | null
          txn_id?: string | null
          txn_type?: string | null
          verification_result: string
        }
        Update: {
          created_at?: string
          custom?: string | null
          id?: string
          matched_order_id?: string | null
          mc_currency?: string | null
          mc_gross?: number | null
          memo?: string | null
          normalized_txn_id?: string | null
          parent_txn_id?: string | null
          payer_email?: string | null
          payment_date?: string | null
          payment_status?: string | null
          raw_payload?: Json | null
          reason?: string | null
          receiver_email?: string | null
          source_ip?: string | null
          txn_id?: string | null
          txn_type?: string | null
          verification_result?: string
        }
        Relationships: []
      }
      plugin_api_keys: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          key_hash: string
          key_prefix: string
          label: string
          last_used_at: string | null
          permissions: NonNullable<Json>
          plugin_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          key_hash: string
          key_prefix: string
          label?: string
          last_used_at?: string | null
          permissions?: NonNullable<Json>
          plugin_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          key_hash?: string
          key_prefix?: string
          label?: string
          last_used_at?: string | null
          permissions?: NonNullable<Json>
          plugin_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "plugin_api_keys_plugin_id_fkey"
            columns: ["plugin_id"]
            isOneToOne: false
            referencedRelation: "plugins"
            referencedColumns: ["id"]
          },
        ]
      }
      plugin_webhook_logs: {
        Row: {
          created_at: string
          event_name: string
          id: string
          payload: NonNullable<Json>
          response_body: string | null
          response_status: number | null
          webhook_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_name: string
          id?: string
          payload?: NonNullable<Json>
          response_body?: string | null
          response_status?: number | null
          webhook_id: string
        }
        Update: {
          created_at?: string
          event_name?: string
          id?: string
          payload?: NonNullable<Json>
          response_body?: string | null
          response_status?: number | null
          webhook_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "plugin_webhook_logs_webhook_id_fkey"
            columns: ["webhook_id"]
            isOneToOne: false
            referencedRelation: "plugin_webhooks"
            referencedColumns: ["id"]
          },
        ]
      }
      plugin_webhooks: {
        Row: {
          created_at: string
          event_name: string
          failure_count: number
          id: string
          is_active: boolean
          last_status: number | null
          last_triggered_at: string | null
          plugin_id: string
          secret: string | null
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          event_name: string
          failure_count?: number
          id?: string
          is_active?: boolean
          last_status?: number | null
          last_triggered_at?: string | null
          plugin_id: string
          secret?: string | null
          url: string
        }
        Update: {
          created_at?: string
          event_name?: string
          failure_count?: number
          id?: string
          is_active?: boolean
          last_status?: number | null
          last_triggered_at?: string | null
          plugin_id?: string
          secret?: string | null
          url?: string
        }
        Relationships: [
          {
            foreignKeyName: "plugin_webhooks_plugin_id_fkey"
            columns: ["plugin_id"]
            isOneToOne: false
            referencedRelation: "plugins"
            referencedColumns: ["id"]
          },
        ]
      }
      plugins: {
        Row: {
          config: NonNullable<Json>
          created_at: string
          description: string
          id: string
          is_active: boolean
          name: string
          plugin_type: string
          updated_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          config?: NonNullable<Json>
          created_at?: string
          description?: string
          id?: string
          is_active?: boolean
          name: string
          plugin_type?: string
          updated_at?: string
          version?: string
        }
        Update: {
          config?: NonNullable<Json>
          created_at?: string
          description?: string
          id?: string
          is_active?: boolean
          name?: string
          plugin_type?: string
          updated_at?: string
          version?: string
        }
        Relationships: []
      }
      pmv2_blacklist_sync_bans: {
        Row: {
          applied_at: string | null
          id: string
          last_error: string | null
          removed_at: string | null
          state: string
          telegram_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          applied_at?: string | null
          id?: string
          last_error?: string | null
          removed_at?: string | null
          state?: string
          telegram_id: string
          updated_at?: string | null
        }
        Update: {
          applied_at?: string | null
          id?: string
          last_error?: string | null
          removed_at?: string | null
          state?: string
          telegram_id?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      pmv2_blacklist_sync_state: {
        Row: {
          enabled: boolean | null
          feed_version: string | null
          id: boolean
          last_error: string | null
          last_synced_at: string | null
          lease_until: string | null
          next_run_at: string | null
          site_host: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean | null
          feed_version?: string | null
          id?: boolean
          last_error?: string | null
          last_synced_at?: string | null
          lease_until?: string | null
          next_run_at?: string | null
          site_host?: string | null
          updated_at?: string | null
        }
        Update: {
          enabled?: boolean | null
          feed_version?: string | null
          id?: boolean
          last_error?: string | null
          last_synced_at?: string | null
          lease_until?: string | null
          next_run_at?: string | null
          site_host?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      pmv2_chat_ban_sync: {
        Row: {
          can_restrict: boolean | null
          chat_id: string
          enabled: boolean | null
          last_error: string | null
          last_synced_at: string | null
          lease_until: string | null
          next_run_at: string | null
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          can_restrict?: boolean | null
          chat_id: string
          enabled?: boolean | null
          last_error?: string | null
          last_synced_at?: string | null
          lease_until?: string | null
          next_run_at?: string | null
          updated_at?: string | null
        }
        Update: {
          can_restrict?: boolean | null
          chat_id?: string
          enabled?: boolean | null
          last_error?: string | null
          last_synced_at?: string | null
          lease_until?: string | null
          next_run_at?: string | null
          updated_at?: string | null
        }
        Relationships: []
      }
      pmv2_chat_ban_sync_bans: {
        Row: {
          chat_id: string
          id: string
          last_error: string | null
          state: string
          telegram_id: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          chat_id: string
          id?: string
          last_error?: string | null
          state?: string
          telegram_id: string
          updated_at?: string | null
        }
        Update: {
          chat_id?: string
          id?: string
          last_error?: string | null
          state?: string
          telegram_id?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      points_rewards_config: {
        Row: {
          created_at: string
          enabled: boolean
          label: string
          points: number
          rule_key: string
          tiers: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          enabled?: boolean
          label: string
          points?: number
          rule_key: string
          tiers?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          created_at?: string
          enabled?: boolean
          label?: string
          points?: number
          rule_key?: string
          tiers?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: []
      }
      points_rewards_pending: {
        Row: {
          claimed_at: string | null
          created_at: string
          id: string
          points: number
          reference: string | null
          rule_key: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          created_at?: string
          id?: string
          points: number
          reference?: string | null
          rule_key: string
          user_id: string
        }
        Update: {
          claimed_at?: string | null
          created_at?: string
          id?: string
          points?: number
          reference?: string | null
          rule_key?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "points_rewards_pending_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      product_categories: {
        Row: {
          category_id: string
          id: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          category_id: string
          id?: string
          product_id: string
        }
        Update: {
          category_id?: string
          id?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_categories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_categories_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      product_reviews: {
        Row: {
          comment: string
          created_at: string
          id: string
          images: string[]
          is_anonymous: boolean
          product_id: string
          rating: number
          source: string
          status: string
          telegram_chat_id: number | null
          telegram_first_name: string | null
          telegram_username: string | null
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          comment?: string
          created_at?: string
          id?: string
          images?: string[]
          is_anonymous?: boolean
          product_id: string
          rating: number
          source?: string
          status?: string
          telegram_chat_id?: number | null
          telegram_first_name?: string | null
          telegram_username?: string | null
          user_id?: string | null
        }
        Update: {
          comment?: string
          created_at?: string
          id?: string
          images?: string[]
          is_anonymous?: boolean
          product_id?: string
          rating?: number
          source?: string
          status?: string
          telegram_chat_id?: number | null
          telegram_first_name?: string | null
          telegram_username?: string | null
          user_id?: string | null
        }
        Relationships: []
      }
      product_stocks: {
        Row: {
          created_at: string
          id: string
          product_id: string
          quantity: number
          updated_at: string
          variant_group_id: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          product_id: string
          quantity?: number
          updated_at?: string
          variant_group_id?: string | null
          variant_id?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          product_id?: string
          quantity?: number
          updated_at?: string
          variant_group_id?: string | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_stocks_variant_group_fkey"
            columns: ["variant_group_id"]
            isOneToOne: false
            referencedRelation: "product_variant_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      product_subcategories: {
        Row: {
          id: string
          product_id: string
          subcategory_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          product_id: string
          subcategory_id: string
        }
        Update: {
          id?: string
          product_id?: string
          subcategory_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "product_subcategories_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_subcategories_subcategory_id_fkey"
            columns: ["subcategory_id"]
            isOneToOne: false
            referencedRelation: "subcategories"
            referencedColumns: ["id"]
          },
        ]
      }
      product_variant_groups: {
        Row: {
          created_at: string
          id: string
          name: string | null
          product_id: string
          sort_order: number
          stock_unit: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name?: string | null
          product_id: string
          sort_order?: number
          stock_unit?: string | null
        }
        Update: {
          created_at?: string
          id?: string
          name?: string | null
          product_id?: string
          sort_order?: number
          stock_unit?: string | null
        }
        Relationships: []
      }
      product_variants: {
        Row: {
          cbdeau_margin_percent: number | null
          cbdeau_meta: Json | null
          cbdeau_product_id: string | null
          cbdeau_reference: string | null
          created_at: string
          group_id: string | null
          id: string
          key_variant_id: string | null
          kinguin_margin_percent: number | null
          kinguin_meta: Json | null
          kinguin_product_id: string | null
          label: string
          price: number
          product_id: string
          promo_price: number | null
          sort_order: number
          stock_deduction: number | null
          stock_unit: string | null
        }
        ComputedFields: never
        Insert: {
          cbdeau_margin_percent?: number | null
          cbdeau_meta?: Json | null
          cbdeau_product_id?: string | null
          cbdeau_reference?: string | null
          created_at?: string
          group_id?: string | null
          id?: string
          key_variant_id?: string | null
          kinguin_margin_percent?: number | null
          kinguin_meta?: Json | null
          kinguin_product_id?: string | null
          label: string
          price?: number
          product_id: string
          promo_price?: number | null
          sort_order?: number
          stock_deduction?: number | null
          stock_unit?: string | null
        }
        Update: {
          cbdeau_margin_percent?: number | null
          cbdeau_meta?: Json | null
          cbdeau_product_id?: string | null
          cbdeau_reference?: string | null
          created_at?: string
          group_id?: string | null
          id?: string
          key_variant_id?: string | null
          kinguin_margin_percent?: number | null
          kinguin_meta?: Json | null
          kinguin_product_id?: string | null
          label?: string
          price?: number
          product_id?: string
          promo_price?: number | null
          sort_order?: number
          stock_deduction?: number | null
          stock_unit?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "product_variants_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "product_variant_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_key_variant_id_fkey"
            columns: ["key_variant_id"]
            isOneToOne: false
            referencedRelation: "key_pack_variants"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "product_variants_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "products"
            referencedColumns: ["id"]
          },
        ]
      }
      products: {
        Row: {
          bitrefill_country: string | null
          bitrefill_currency: string | null
          bitrefill_meta: Json | null
          bitrefill_package_id: string | null
          bitrefill_product_id: string | null
          category_id: string | null
          cbdeau_meta: Json | null
          cbdeau_product_id: string | null
          cbdeau_reference: string | null
          created_at: string
          description: string | null
          id: string
          image_group_ids: string[]
          image_url: string | null
          image_urls: string[]
          is_active: boolean
          is_pinned: boolean
          key_pack_id: string | null
          kinguin_meta: Json | null
          kinguin_product_id: string | null
          name: string
          price: number
          product_type: string
          referral_cashback_enabled: boolean
          referral_cashback_percent: number
          reseller_meta: Json | null
          reseller_remote_id: string | null
          reseller_source_id: string | null
          sort_order: number
          stats_public: boolean
          stock_tracking_enabled: boolean
          stock_unit: string
          subcategory_id: string | null
          video_group_ids: string[]
          video_url: string | null
          video_urls: string[]
        }
        ComputedFields: never
        Insert: {
          bitrefill_country?: string | null
          bitrefill_currency?: string | null
          bitrefill_meta?: Json | null
          bitrefill_package_id?: string | null
          bitrefill_product_id?: string | null
          category_id?: string | null
          cbdeau_meta?: Json | null
          cbdeau_product_id?: string | null
          cbdeau_reference?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_group_ids?: string[]
          image_url?: string | null
          image_urls?: string[]
          is_active?: boolean
          is_pinned?: boolean
          key_pack_id?: string | null
          kinguin_meta?: Json | null
          kinguin_product_id?: string | null
          name: string
          price?: number
          product_type?: string
          referral_cashback_enabled?: boolean
          referral_cashback_percent?: number
          reseller_meta?: Json | null
          reseller_remote_id?: string | null
          reseller_source_id?: string | null
          sort_order?: number
          stats_public?: boolean
          stock_tracking_enabled?: boolean
          stock_unit?: string
          subcategory_id?: string | null
          video_group_ids?: string[]
          video_url?: string | null
          video_urls?: string[]
        }
        Update: {
          bitrefill_country?: string | null
          bitrefill_currency?: string | null
          bitrefill_meta?: Json | null
          bitrefill_package_id?: string | null
          bitrefill_product_id?: string | null
          category_id?: string | null
          cbdeau_meta?: Json | null
          cbdeau_product_id?: string | null
          cbdeau_reference?: string | null
          created_at?: string
          description?: string | null
          id?: string
          image_group_ids?: string[]
          image_url?: string | null
          image_urls?: string[]
          is_active?: boolean
          is_pinned?: boolean
          key_pack_id?: string | null
          kinguin_meta?: Json | null
          kinguin_product_id?: string | null
          name?: string
          price?: number
          product_type?: string
          referral_cashback_enabled?: boolean
          referral_cashback_percent?: number
          reseller_meta?: Json | null
          reseller_remote_id?: string | null
          reseller_source_id?: string | null
          sort_order?: number
          stats_public?: boolean
          stock_tracking_enabled?: boolean
          stock_unit?: string
          subcategory_id?: string | null
          video_group_ids?: string[]
          video_url?: string | null
          video_urls?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "products_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_key_pack_id_fkey"
            columns: ["key_pack_id"]
            isOneToOne: false
            referencedRelation: "key_packs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "products_subcategory_id_fkey"
            columns: ["subcategory_id"]
            isOneToOne: false
            referencedRelation: "subcategories"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          attempts: number
          id: string
          key: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          id?: string
          key: string
          window_start?: string
        }
        Update: {
          attempts?: number
          id?: string
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      recharge_coupons: {
        Row: {
          amount_eur: number
          assigned_at: string | null
          assigned_to: string | null
          batch_id: string | null
          code: string
          coupon_type: string
          created_at: string
          created_by: string | null
          expires_at: string | null
          id: string
          is_active: boolean
          redeemed_at: string | null
          redeemed_by: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_eur: number
          assigned_at?: string | null
          assigned_to?: string | null
          batch_id?: string | null
          code: string
          coupon_type?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          redeemed_at?: string | null
          redeemed_by?: string | null
          updated_at?: string
        }
        Update: {
          amount_eur?: number
          assigned_at?: string | null
          assigned_to?: string | null
          batch_id?: string | null
          code?: string
          coupon_type?: string
          created_at?: string
          created_by?: string | null
          expires_at?: string | null
          id?: string
          is_active?: boolean
          redeemed_at?: string | null
          redeemed_by?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      referral_cashback_credits: {
        Row: {
          amount_eur: number
          buyer_user_id: string
          created_at: string
          id: string
          order_id: string
          referrer_user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_eur: number
          buyer_user_id: string
          created_at?: string
          id?: string
          order_id: string
          referrer_user_id: string
        }
        Update: {
          amount_eur?: number
          buyer_user_id?: string
          created_at?: string
          id?: string
          order_id?: string
          referrer_user_id?: string
        }
        Relationships: []
      }
      referral_tiers: {
        Row: {
          created_at: string
          icon: string
          id: string
          label: string
          min_referrals: number
          points_reward: number
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          icon?: string
          id?: string
          label: string
          min_referrals?: number
          points_reward?: number
          sort_order?: number
          updated_at?: string
        }
        Update: {
          created_at?: string
          icon?: string
          id?: string
          label?: string
          min_referrals?: number
          points_reward?: number
          sort_order?: number
          updated_at?: string
        }
        Relationships: []
      }
      reseller_api_keys: {
        Row: {
          allowed_category_ids: string[]
          allowed_ips: string[]
          created_at: string
          created_by: string | null
          discount_percent: number
          id: string
          is_active: boolean
          key_hash: string
          key_prefix: string
          label: string
          last_used_at: string | null
          notes: string | null
          request_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          allowed_category_ids?: string[]
          allowed_ips?: string[]
          created_at?: string
          created_by?: string | null
          discount_percent?: number
          id?: string
          is_active?: boolean
          key_hash: string
          key_prefix: string
          label: string
          last_used_at?: string | null
          notes?: string | null
          request_count?: number
          updated_at?: string
        }
        Update: {
          allowed_category_ids?: string[]
          allowed_ips?: string[]
          created_at?: string
          created_by?: string | null
          discount_percent?: number
          id?: string
          is_active?: boolean
          key_hash?: string
          key_prefix?: string
          label?: string
          last_used_at?: string | null
          notes?: string | null
          request_count?: number
          updated_at?: string
        }
        Relationships: []
      }
      reseller_archives: {
        Row: {
          archived_at: string
          id: string
          ref: string
          scope: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string
          id?: string
          ref: string
          scope: string
        }
        Update: {
          archived_at?: string
          id?: string
          ref?: string
          scope?: string
        }
        Relationships: []
      }
      reseller_order_forwards: {
        Row: {
          amount_eur: number
          auto_ticket: boolean
          callback_secret: string | null
          created_at: string
          error: string | null
          id: string
          items: NonNullable<Json>
          order_id: string
          sent_at: string | null
          sent_by: string | null
          shipping_included: boolean
          source_id: string | null
          source_label: string | null
          status: string
          ticket_sent_at: string | null
          ticket_tracking_hash: string | null
          tracking_message: string | null
          tracking_number: string | null
          tracking_received_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_eur?: number
          auto_ticket?: boolean
          callback_secret?: string | null
          created_at?: string
          error?: string | null
          id?: string
          items?: NonNullable<Json>
          order_id: string
          sent_at?: string | null
          sent_by?: string | null
          shipping_included?: boolean
          source_id?: string | null
          source_label?: string | null
          status?: string
          ticket_sent_at?: string | null
          ticket_tracking_hash?: string | null
          tracking_message?: string | null
          tracking_number?: string | null
          tracking_received_at?: string | null
          updated_at?: string
        }
        Update: {
          amount_eur?: number
          auto_ticket?: boolean
          callback_secret?: string | null
          created_at?: string
          error?: string | null
          id?: string
          items?: NonNullable<Json>
          order_id?: string
          sent_at?: string | null
          sent_by?: string | null
          shipping_included?: boolean
          source_id?: string | null
          source_label?: string | null
          status?: string
          ticket_sent_at?: string | null
          ticket_tracking_hash?: string | null
          tracking_message?: string | null
          tracking_number?: string | null
          tracking_received_at?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_order_forwards_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "reseller_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_payouts: {
        Row: {
          amount_eur: number
          attempts: number
          created_at: string
          crypto_amount: number | null
          currency: string | null
          destination_address: string | null
          error: string | null
          fee_eur: number | null
          id: string
          items: NonNullable<Json>
          order_id: string
          sent_at: string | null
          source_id: string | null
          source_label: string | null
          status: string
          txid: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_eur?: number
          attempts?: number
          created_at?: string
          crypto_amount?: number | null
          currency?: string | null
          destination_address?: string | null
          error?: string | null
          fee_eur?: number | null
          id?: string
          items?: NonNullable<Json>
          order_id: string
          sent_at?: string | null
          source_id?: string | null
          source_label?: string | null
          status?: string
          txid?: string | null
          updated_at?: string
        }
        Update: {
          amount_eur?: number
          attempts?: number
          created_at?: string
          crypto_amount?: number | null
          currency?: string | null
          destination_address?: string | null
          error?: string | null
          fee_eur?: number | null
          id?: string
          items?: NonNullable<Json>
          order_id?: string
          sent_at?: string | null
          source_id?: string | null
          source_label?: string | null
          status?: string
          txid?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_payouts_source_id_fkey"
            columns: ["source_id"]
            isOneToOne: false
            referencedRelation: "reseller_sources"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_sales: {
        Row: {
          amount_eur: number
          api_key_id: string | null
          api_key_label: string | null
          buyer_shop: string | null
          callback_secret: string | null
          callback_url: string | null
          created_at: string
          crypto_amount: number | null
          currency: string | null
          destination_address: string | null
          fulfillment_status: string | null
          id: string
          items: NonNullable<Json>
          remote_order_ref: string | null
          shipping_info: NonNullable<Json>
          status: string
          tracking_message: string | null
          tracking_number: string | null
          tracking_push_error: string | null
          tracking_pushed_at: string | null
          tracking_sent_at: string | null
          txid: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          amount_eur?: number
          api_key_id?: string | null
          api_key_label?: string | null
          buyer_shop?: string | null
          callback_secret?: string | null
          callback_url?: string | null
          created_at?: string
          crypto_amount?: number | null
          currency?: string | null
          destination_address?: string | null
          fulfillment_status?: string | null
          id?: string
          items?: NonNullable<Json>
          remote_order_ref?: string | null
          shipping_info?: NonNullable<Json>
          status?: string
          tracking_message?: string | null
          tracking_number?: string | null
          tracking_push_error?: string | null
          tracking_pushed_at?: string | null
          tracking_sent_at?: string | null
          txid?: string | null
          updated_at?: string
        }
        Update: {
          amount_eur?: number
          api_key_id?: string | null
          api_key_label?: string | null
          buyer_shop?: string | null
          callback_secret?: string | null
          callback_url?: string | null
          created_at?: string
          crypto_amount?: number | null
          currency?: string | null
          destination_address?: string | null
          fulfillment_status?: string | null
          id?: string
          items?: NonNullable<Json>
          remote_order_ref?: string | null
          shipping_info?: NonNullable<Json>
          status?: string
          tracking_message?: string | null
          tracking_number?: string | null
          tracking_push_error?: string | null
          tracking_pushed_at?: string | null
          tracking_sent_at?: string | null
          txid?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "reseller_sales_api_key_id_fkey"
            columns: ["api_key_id"]
            isOneToOne: false
            referencedRelation: "reseller_api_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      reseller_sources: {
        Row: {
          api_key_encrypted: string
          base_url: string
          created_at: string
          default_markup_percent: number
          id: string
          is_active: boolean
          key_prefix: string | null
          label: string
          last_sync_at: string | null
          payout_addresses: NonNullable<Json>
          payout_addresses_synced_at: string | null
          payout_enabled: boolean
          payout_max_eur: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          api_key_encrypted: string
          base_url: string
          created_at?: string
          default_markup_percent?: number
          id?: string
          is_active?: boolean
          key_prefix?: string | null
          label: string
          last_sync_at?: string | null
          payout_addresses?: NonNullable<Json>
          payout_addresses_synced_at?: string | null
          payout_enabled?: boolean
          payout_max_eur?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          api_key_encrypted?: string
          base_url?: string
          created_at?: string
          default_markup_percent?: number
          id?: string
          is_active?: boolean
          key_prefix?: string | null
          label?: string
          last_sync_at?: string | null
          payout_addresses?: NonNullable<Json>
          payout_addresses_synced_at?: string | null
          payout_enabled?: boolean
          payout_max_eur?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      rocket_bankroll: {
        Row: {
          balance_eur: number
          created_at: string
          id: number
          total_admin_in_eur: number
          total_admin_out_eur: number
          total_in_eur: number
          total_out_eur: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          balance_eur?: number
          created_at?: string
          id?: number
          total_admin_in_eur?: number
          total_admin_out_eur?: number
          total_in_eur?: number
          total_out_eur?: number
          updated_at?: string
        }
        Update: {
          balance_eur?: number
          created_at?: string
          id?: number
          total_admin_in_eur?: number
          total_admin_out_eur?: number
          total_in_eur?: number
          total_out_eur?: number
          updated_at?: string
        }
        Relationships: []
      }
      rocket_bankroll_ledger: {
        Row: {
          amount_eur: number
          balance_after_eur: number
          created_at: string
          id: string
          note: string | null
          round_id: string | null
          type: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          amount_eur: number
          balance_after_eur: number
          created_at?: string
          id?: string
          note?: string | null
          round_id?: string | null
          type: string
          user_id?: string | null
        }
        Update: {
          amount_eur?: number
          balance_after_eur?: number
          created_at?: string
          id?: string
          note?: string | null
          round_id?: string | null
          type?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rocket_bankroll_ledger_round_id_fkey"
            columns: ["round_id"]
            isOneToOne: false
            referencedRelation: "rocket_rounds"
            referencedColumns: ["id"]
          },
        ]
      }
      rocket_bets: {
        Row: {
          amount_eur: number
          auto_cashout: number | null
          capped: boolean
          cashed_out_at: string | null
          cashout_multiplier: number | null
          created_at: string
          id: string
          payout_eur: number | null
          requested_payout_eur: number | null
          round_id: string
          user_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          amount_eur: number
          auto_cashout?: number | null
          capped?: boolean
          cashed_out_at?: string | null
          cashout_multiplier?: number | null
          created_at?: string
          id?: string
          payout_eur?: number | null
          requested_payout_eur?: number | null
          round_id: string
          user_id: string
          username?: string | null
        }
        Update: {
          amount_eur?: number
          auto_cashout?: number | null
          capped?: boolean
          cashed_out_at?: string | null
          cashout_multiplier?: number | null
          created_at?: string
          id?: string
          payout_eur?: number | null
          requested_payout_eur?: number | null
          round_id?: string
          user_id?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rocket_bets_round_id_fkey"
            columns: ["round_id"]
            isOneToOne: false
            referencedRelation: "rocket_rounds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "rocket_bets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      rocket_bot_bets: {
        Row: {
          amount_eur: number
          auto_cashout: number | null
          cashout_multiplier: number | null
          created_at: string
          id: string
          payout_eur: number | null
          round_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          amount_eur: number
          auto_cashout?: number | null
          cashout_multiplier?: number | null
          created_at?: string
          id?: string
          payout_eur?: number | null
          round_id: string
          username?: string | null
        }
        Update: {
          amount_eur?: number
          auto_cashout?: number | null
          cashout_multiplier?: number | null
          created_at?: string
          id?: string
          payout_eur?: number | null
          round_id?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rocket_bot_bets_round_id_fkey"
            columns: ["round_id"]
            isOneToOne: false
            referencedRelation: "rocket_rounds"
            referencedColumns: ["id"]
          },
        ]
      }
      rocket_pending_bets: {
        Row: {
          amount_eur: number
          auto_cashout: number | null
          created_at: string
          id: string
          updated_at: string
          user_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          amount_eur: number
          auto_cashout?: number | null
          created_at?: string
          id?: string
          updated_at?: string
          user_id: string
          username?: string | null
        }
        Update: {
          amount_eur?: number
          auto_cashout?: number | null
          created_at?: string
          id?: string
          updated_at?: string
          user_id?: string
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "rocket_pending_bets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      rocket_round_secrets: {
        Row: {
          crash_multiplier: number
          created_at: string
          round_id: string
          server_seed: string
        }
        ComputedFields: never
        Insert: {
          crash_multiplier: number
          created_at?: string
          round_id: string
          server_seed: string
        }
        Update: {
          crash_multiplier?: number
          created_at?: string
          round_id?: string
          server_seed?: string
        }
        Relationships: [
          {
            foreignKeyName: "rocket_round_secrets_round_id_fkey"
            columns: ["round_id"]
            isOneToOne: true
            referencedRelation: "rocket_rounds"
            referencedColumns: ["id"]
          },
        ]
      }
      rocket_rounds: {
        Row: {
          betting_ends_at: string
          crash_multiplier: number | null
          crashed_at: string | null
          created_at: string
          id: string
          nonce: number
          phase: string
          seed_hash: string
          server_seed_revealed: string | null
          started_at: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          betting_ends_at: string
          crash_multiplier?: number | null
          crashed_at?: string | null
          created_at?: string
          id?: string
          nonce?: number
          phase?: string
          seed_hash: string
          server_seed_revealed?: string | null
          started_at?: string | null
          updated_at?: string
        }
        Update: {
          betting_ends_at?: string
          crash_multiplier?: number | null
          crashed_at?: string | null
          created_at?: string
          id?: string
          nonce?: number
          phase?: string
          seed_hash?: string
          server_seed_revealed?: string | null
          started_at?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      schema_migrations: {
        Row: {
          applied_at: string
          checksum: string
          duration_ms: number | null
          error: string | null
          filename: string
          id: string
          status: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          checksum: string
          duration_ms?: number | null
          error?: string | null
          filename: string
          id?: string
          status?: string
        }
        Update: {
          applied_at?: string
          checksum?: string
          duration_ms?: number | null
          error?: string | null
          filename?: string
          id?: string
          status?: string
        }
        Relationships: []
      }
      seo_settings: {
        Row: {
          author: string
          block_ai_bots: boolean
          block_social_bots: boolean
          canonical_base: string
          description: string
          follow_enabled: boolean
          id: number
          index_enabled: boolean
          jsonld_enabled: boolean
          max_image_preview: string
          max_snippet: number
          noarchive: boolean
          noimageindex: boolean
          og_image: string
          og_type: string
          organization_logo: string
          organization_name: string
          robots_extra: string
          site_title: string
          sitemap_enabled: boolean
          sitemap_include_blog: boolean
          sitemap_include_pages: boolean
          sitemap_include_products: boolean
          stealth_exceptions: string[]
          stealth_mode: boolean
          title_template: string
          twitter_site: string
          updated_at: string
          verif_bing: string
          verif_google: string
          verif_pinterest: string
          verif_yandex: string
        }
        ComputedFields: never
        Insert: {
          author?: string
          block_ai_bots?: boolean
          block_social_bots?: boolean
          canonical_base?: string
          description?: string
          follow_enabled?: boolean
          id?: number
          index_enabled?: boolean
          jsonld_enabled?: boolean
          max_image_preview?: string
          max_snippet?: number
          noarchive?: boolean
          noimageindex?: boolean
          og_image?: string
          og_type?: string
          organization_logo?: string
          organization_name?: string
          robots_extra?: string
          site_title?: string
          sitemap_enabled?: boolean
          sitemap_include_blog?: boolean
          sitemap_include_pages?: boolean
          sitemap_include_products?: boolean
          stealth_exceptions?: string[]
          stealth_mode?: boolean
          title_template?: string
          twitter_site?: string
          updated_at?: string
          verif_bing?: string
          verif_google?: string
          verif_pinterest?: string
          verif_yandex?: string
        }
        Update: {
          author?: string
          block_ai_bots?: boolean
          block_social_bots?: boolean
          canonical_base?: string
          description?: string
          follow_enabled?: boolean
          id?: number
          index_enabled?: boolean
          jsonld_enabled?: boolean
          max_image_preview?: string
          max_snippet?: number
          noarchive?: boolean
          noimageindex?: boolean
          og_image?: string
          og_type?: string
          organization_logo?: string
          organization_name?: string
          robots_extra?: string
          site_title?: string
          sitemap_enabled?: boolean
          sitemap_include_blog?: boolean
          sitemap_include_pages?: boolean
          sitemap_include_products?: boolean
          stealth_exceptions?: string[]
          stealth_mode?: boolean
          title_template?: string
          twitter_site?: string
          updated_at?: string
          verif_bing?: string
          verif_google?: string
          verif_pinterest?: string
          verif_yandex?: string
        }
        Relationships: []
      }
      session_tokens: {
        Row: {
          created_at: string
          expires_at: string
          id: string
          token_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          expires_at?: string
          id?: string
          token_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          expires_at?: string
          id?: string
          token_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "session_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      shipping_methods: {
        Row: {
          created_at: string
          delivery_time: string
          description: string
          form_fields: NonNullable<Json>
          id: string
          is_active: boolean
          price: number
          sort_order: number
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          delivery_time?: string
          description?: string
          form_fields?: NonNullable<Json>
          id?: string
          is_active?: boolean
          price?: number
          sort_order?: number
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          delivery_time?: string
          description?: string
          form_fields?: NonNullable<Json>
          id?: string
          is_active?: boolean
          price?: number
          sort_order?: number
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      site_settings: {
        Row: {
          announcement_bg_color: string | null
          announcement_text_color: string | null
          banner_url: string | null
          banner_videos: string[]
          chat_enabled: boolean
          chat_reopen_at: string | null
          default_theme_slug: string
          default_view_mode: string
          home_announcements: NonNullable<Json>
          home_layout: string
          home_page_blocks: Json | null
          id: number
          meetup_ticket_enabled: boolean
          min_order_amount: number
          min_order_enabled: boolean
          pwa_background_color: string
          pwa_categories: string[]
          pwa_description: string | null
          pwa_display: string
          pwa_icon_maskable: boolean
          pwa_icon_url: string | null
          pwa_install_prompt_enabled: boolean
          pwa_name: string | null
          pwa_orientation: string
          pwa_short_name: string | null
          pwa_tg_app_short_name: string | null
          pwa_tg_auto: boolean
          pwa_tg_button: string | null
          pwa_tg_delay_s: number
          pwa_tg_enabled: boolean
          pwa_tg_redisplay_days: number
          pwa_tg_text: string | null
          pwa_tg_title: string | null
          pwa_theme_color: string
          rocket_betting_seconds: number
          rocket_bots_enabled: boolean
          rocket_bots_max: number
          rocket_bots_max_bet_eur: number
          rocket_bots_max_bet_points: number
          rocket_bots_min: number
          rocket_bots_min_bet_eur: number
          rocket_bots_min_bet_points: number
          rocket_default_bet_points: number
          rocket_enabled: boolean
          rocket_game_description: string | null
          rocket_game_enabled: boolean
          rocket_game_label: string | null
          rocket_game_url: string | null
          rocket_house_edge_percent: number
          rocket_max_bet_eur: number
          rocket_max_bet_points: number
          rocket_max_payout_eur: number
          rocket_max_payout_points: number
          rocket_min_bet_eur: number
          rocket_min_bet_points: number
          site_slogan: string
          site_title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          announcement_bg_color?: string | null
          announcement_text_color?: string | null
          banner_url?: string | null
          banner_videos?: string[]
          chat_enabled?: boolean
          chat_reopen_at?: string | null
          default_theme_slug?: string
          default_view_mode?: string
          home_announcements?: NonNullable<Json>
          home_layout?: string
          home_page_blocks?: Json | null
          id?: number
          meetup_ticket_enabled?: boolean
          min_order_amount?: number
          min_order_enabled?: boolean
          pwa_background_color?: string
          pwa_categories?: string[]
          pwa_description?: string | null
          pwa_display?: string
          pwa_icon_maskable?: boolean
          pwa_icon_url?: string | null
          pwa_install_prompt_enabled?: boolean
          pwa_name?: string | null
          pwa_orientation?: string
          pwa_short_name?: string | null
          pwa_tg_app_short_name?: string | null
          pwa_tg_auto?: boolean
          pwa_tg_button?: string | null
          pwa_tg_delay_s?: number
          pwa_tg_enabled?: boolean
          pwa_tg_redisplay_days?: number
          pwa_tg_text?: string | null
          pwa_tg_title?: string | null
          pwa_theme_color?: string
          rocket_betting_seconds?: number
          rocket_bots_enabled?: boolean
          rocket_bots_max?: number
          rocket_bots_max_bet_eur?: number
          rocket_bots_max_bet_points?: number
          rocket_bots_min?: number
          rocket_bots_min_bet_eur?: number
          rocket_bots_min_bet_points?: number
          rocket_default_bet_points?: number
          rocket_enabled?: boolean
          rocket_game_description?: string | null
          rocket_game_enabled?: boolean
          rocket_game_label?: string | null
          rocket_game_url?: string | null
          rocket_house_edge_percent?: number
          rocket_max_bet_eur?: number
          rocket_max_bet_points?: number
          rocket_max_payout_eur?: number
          rocket_max_payout_points?: number
          rocket_min_bet_eur?: number
          rocket_min_bet_points?: number
          site_slogan?: string
          site_title?: string
          updated_at?: string
        }
        Update: {
          announcement_bg_color?: string | null
          announcement_text_color?: string | null
          banner_url?: string | null
          banner_videos?: string[]
          chat_enabled?: boolean
          chat_reopen_at?: string | null
          default_theme_slug?: string
          default_view_mode?: string
          home_announcements?: NonNullable<Json>
          home_layout?: string
          home_page_blocks?: Json | null
          id?: number
          meetup_ticket_enabled?: boolean
          min_order_amount?: number
          min_order_enabled?: boolean
          pwa_background_color?: string
          pwa_categories?: string[]
          pwa_description?: string | null
          pwa_display?: string
          pwa_icon_maskable?: boolean
          pwa_icon_url?: string | null
          pwa_install_prompt_enabled?: boolean
          pwa_name?: string | null
          pwa_orientation?: string
          pwa_short_name?: string | null
          pwa_tg_app_short_name?: string | null
          pwa_tg_auto?: boolean
          pwa_tg_button?: string | null
          pwa_tg_delay_s?: number
          pwa_tg_enabled?: boolean
          pwa_tg_redisplay_days?: number
          pwa_tg_text?: string | null
          pwa_tg_title?: string | null
          pwa_theme_color?: string
          rocket_betting_seconds?: number
          rocket_bots_enabled?: boolean
          rocket_bots_max?: number
          rocket_bots_max_bet_eur?: number
          rocket_bots_max_bet_points?: number
          rocket_bots_min?: number
          rocket_bots_min_bet_eur?: number
          rocket_bots_min_bet_points?: number
          rocket_default_bet_points?: number
          rocket_enabled?: boolean
          rocket_game_description?: string | null
          rocket_game_enabled?: boolean
          rocket_game_label?: string | null
          rocket_game_url?: string | null
          rocket_house_edge_percent?: number
          rocket_max_bet_eur?: number
          rocket_max_bet_points?: number
          rocket_max_payout_eur?: number
          rocket_max_payout_points?: number
          rocket_min_bet_eur?: number
          rocket_min_bet_points?: number
          site_slogan?: string
          site_title?: string
          updated_at?: string
        }
        Relationships: []
      }
      site_subdomains: {
        Row: {
          created_at: string
          id: string
          is_active: boolean
          label: string
          last_seen_at: string | null
          mode: string
          nav_menu_id: string | null
          redirect_url: string | null
          slug: string
          target_menu_id: string | null
          target_page_slug: string | null
          theme_key: string | null
          updated_at: string
          visits: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_active?: boolean
          label?: string
          last_seen_at?: string | null
          mode?: string
          nav_menu_id?: string | null
          redirect_url?: string | null
          slug: string
          target_menu_id?: string | null
          target_page_slug?: string | null
          theme_key?: string | null
          updated_at?: string
          visits?: number
        }
        Update: {
          created_at?: string
          id?: string
          is_active?: boolean
          label?: string
          last_seen_at?: string | null
          mode?: string
          nav_menu_id?: string | null
          redirect_url?: string | null
          slug?: string
          target_menu_id?: string | null
          target_page_slug?: string | null
          theme_key?: string | null
          updated_at?: string
          visits?: number
        }
        Relationships: []
      }
      social_icon_presets: {
        Row: {
          created_at: string
          icon_url: string
          id: string
          label: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          icon_url: string
          id?: string
          label?: string
        }
        Update: {
          created_at?: string
          icon_url?: string
          id?: string
          label?: string
        }
        Relationships: []
      }
      social_links: {
        Row: {
          created_at: string
          description: string
          icon_url: string
          id: string
          is_active: boolean
          sort_order: number
          title: string
          url: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          description?: string
          icon_url?: string
          id?: string
          is_active?: boolean
          sort_order?: number
          title?: string
          url?: string
        }
        Update: {
          created_at?: string
          description?: string
          icon_url?: string
          id?: string
          is_active?: boolean
          sort_order?: number
          title?: string
          url?: string
        }
        Relationships: []
      }
      sticker_packs: {
        Row: {
          cover_url: string | null
          created_at: string
          id: string
          is_active: boolean
          name: string
          position: number
          slug: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          cover_url?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name: string
          position?: number
          slug: string
          updated_at?: string
        }
        Update: {
          cover_url?: string | null
          created_at?: string
          id?: string
          is_active?: boolean
          name?: string
          position?: number
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      stickers: {
        Row: {
          created_at: string
          emoji: string | null
          id: string
          image_url: string
          pack_id: string
          position: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          emoji?: string | null
          id?: string
          image_url: string
          pack_id: string
          position?: number
        }
        Update: {
          created_at?: string
          emoji?: string | null
          id?: string
          image_url?: string
          pack_id?: string
          position?: number
        }
        Relationships: [
          {
            foreignKeyName: "stickers_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "sticker_packs"
            referencedColumns: ["id"]
          },
        ]
      }
      stock_movements: {
        Row: {
          admin_user_id: string | null
          admin_username: string | null
          created_at: string
          delta: number
          id: string
          movement_type: string
          note: string | null
          product_id: string
          total_price: number | null
          unit: string
          variant_group_id: string | null
          variant_id: string | null
        }
        ComputedFields: never
        Insert: {
          admin_user_id?: string | null
          admin_username?: string | null
          created_at?: string
          delta: number
          id?: string
          movement_type: string
          note?: string | null
          product_id: string
          total_price?: number | null
          unit?: string
          variant_group_id?: string | null
          variant_id?: string | null
        }
        Update: {
          admin_user_id?: string | null
          admin_username?: string | null
          created_at?: string
          delta?: number
          id?: string
          movement_type?: string
          note?: string | null
          product_id?: string
          total_price?: number | null
          unit?: string
          variant_group_id?: string | null
          variant_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "stock_movements_variant_group_fkey"
            columns: ["variant_group_id"]
            isOneToOne: false
            referencedRelation: "product_variant_groups"
            referencedColumns: ["id"]
          },
        ]
      }
      stored_key_reveals: {
        Row: {
          admin_id: string | null
          id: string
          key_id: string
          revealed_at: string
        }
        ComputedFields: never
        Insert: {
          admin_id?: string | null
          id?: string
          key_id: string
          revealed_at?: string
        }
        Update: {
          admin_id?: string | null
          id?: string
          key_id?: string
          revealed_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "stored_key_reveals_key_id_fkey"
            columns: ["key_id"]
            isOneToOne: false
            referencedRelation: "stored_keys"
            referencedColumns: ["id"]
          },
        ]
      }
      stored_keys: {
        Row: {
          created_at: string
          id: string
          is_used: boolean
          note: string | null
          order_id: string | null
          order_item_id: string | null
          pack_id: string
          used_at: string | null
          user_id: string | null
          value_encrypted: string
          value_hash: string
          variant_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_used?: boolean
          note?: string | null
          order_id?: string | null
          order_item_id?: string | null
          pack_id: string
          used_at?: string | null
          user_id?: string | null
          value_encrypted: string
          value_hash: string
          variant_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_used?: boolean
          note?: string | null
          order_id?: string | null
          order_item_id?: string | null
          pack_id?: string
          used_at?: string | null
          user_id?: string | null
          value_encrypted?: string
          value_hash?: string
          variant_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "stored_keys_pack_id_fkey"
            columns: ["pack_id"]
            isOneToOne: false
            referencedRelation: "key_packs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "stored_keys_variant_id_fkey"
            columns: ["variant_id"]
            isOneToOne: false
            referencedRelation: "key_pack_variants"
            referencedColumns: ["id"]
          },
        ]
      }
      subcategories: {
        Row: {
          category_id: string
          created_at: string
          id: string
          name: string
          sort_order: number
        }
        ComputedFields: never
        Insert: {
          category_id: string
          created_at?: string
          id?: string
          name: string
          sort_order?: number
        }
        Update: {
          category_id?: string
          created_at?: string
          id?: string
          name?: string
          sort_order?: number
        }
        Relationships: [
          {
            foreignKeyName: "subcategories_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      support_tickets: {
        Row: {
          archived_at: string | null
          created_at: string
          id: string
          order_id: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          created_at?: string
          id?: string
          order_id: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          archived_at?: string | null
          created_at?: string
          id?: string
          order_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      telegram_admin_notifications: {
        Row: {
          buttons: NonNullable<Json>
          created_at: string
          default_buttons: NonNullable<Json>
          default_template: string
          description: string
          event_key: string
          id: string
          is_enabled: boolean
          label: string
          message_template: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          buttons?: NonNullable<Json>
          created_at?: string
          default_buttons?: NonNullable<Json>
          default_template?: string
          description?: string
          event_key: string
          id?: string
          is_enabled?: boolean
          label: string
          message_template?: string
          updated_at?: string
        }
        Update: {
          buttons?: NonNullable<Json>
          created_at?: string
          default_buttons?: NonNullable<Json>
          default_template?: string
          description?: string
          event_key?: string
          id?: string
          is_enabled?: boolean
          label?: string
          message_template?: string
          updated_at?: string
        }
        Relationships: []
      }
      telegram_announce_templates: {
        Row: {
          created_at: string
          encrypted_payload: string
          id: string
          name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          encrypted_payload: string
          id?: string
          name: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          encrypted_payload?: string
          id?: string
          name?: string
          updated_at?: string
        }
        Relationships: []
      }
      telegram_archived_messages: {
        Row: {
          chat_id: number
          created_at: string
          encrypted_media_path: string | null
          encrypted_payload: string
          id: string
          message_type: string
          original_date: string
          telegram_message_id: number
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          created_at?: string
          encrypted_media_path?: string | null
          encrypted_payload: string
          id?: string
          message_type?: string
          original_date: string
          telegram_message_id: number
        }
        Update: {
          chat_id?: number
          created_at?: string
          encrypted_media_path?: string | null
          encrypted_payload?: string
          id?: string
          message_type?: string
          original_date?: string
          telegram_message_id?: number
        }
        Relationships: []
      }
      telegram_broadcast_deliveries: {
        Row: {
          chat_id: string
          created_at: string
          job_id: string
        }
        ComputedFields: never
        Insert: {
          chat_id: string
          created_at?: string
          job_id: string
        }
        Update: {
          chat_id?: string
          created_at?: string
          job_id?: string
        }
        Relationships: []
      }
      telegram_broadcast_jobs: {
        Row: {
          blocked: number
          bot_target: string
          buttons: Json | null
          created_at: string
          cursor_index: number
          error: string | null
          failed: number
          finished_at: string | null
          id: string
          idempotency_key: string | null
          locked_until: string | null
          media_count: number
          message_text: string | null
          payload: Json | null
          sender_username: string | null
          sent: number
          status: string
          targets: Json | null
          total: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          blocked?: number
          bot_target?: string
          buttons?: Json | null
          created_at?: string
          cursor_index?: number
          error?: string | null
          failed?: number
          finished_at?: string | null
          id?: string
          idempotency_key?: string | null
          locked_until?: string | null
          media_count?: number
          message_text?: string | null
          payload?: Json | null
          sender_username?: string | null
          sent?: number
          status?: string
          targets?: Json | null
          total?: number
          updated_at?: string
        }
        Update: {
          blocked?: number
          bot_target?: string
          buttons?: Json | null
          created_at?: string
          cursor_index?: number
          error?: string | null
          failed?: number
          finished_at?: string | null
          id?: string
          idempotency_key?: string | null
          locked_until?: string | null
          media_count?: number
          message_text?: string | null
          payload?: Json | null
          sender_username?: string | null
          sent?: number
          status?: string
          targets?: Json | null
          total?: number
          updated_at?: string
        }
        Relationships: []
      }
      telegram_captcha: {
        Row: {
          bot_kind: string | null
          chat_id: number
          code: string
          created_at: string
          expires_at: string
          id: string
          message_id: number | null
        }
        ComputedFields: never
        Insert: {
          bot_kind?: string | null
          chat_id: number
          code: string
          created_at?: string
          expires_at?: string
          id?: string
          message_id?: number | null
        }
        Update: {
          bot_kind?: string | null
          chat_id?: number
          code?: string
          created_at?: string
          expires_at?: string
          id?: string
          message_id?: number | null
        }
        Relationships: []
      }
      telegram_captcha_challenges: {
        Row: {
          attempts: number
          chat_id: number
          correct_x: number
          created_at: string
          decoy_shape: string | null
          decoy_x: number
          expires_at: string
          failed: boolean
          id: string
          piece_size: number | null
          piece_y: number
          shape: string | null
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          chat_id: number
          correct_x: number
          created_at?: string
          decoy_shape?: string | null
          decoy_x: number
          expires_at?: string
          failed?: boolean
          id?: string
          piece_size?: number | null
          piece_y: number
          shape?: string | null
          used_at?: string | null
        }
        Update: {
          attempts?: number
          chat_id?: number
          correct_x?: number
          created_at?: string
          decoy_shape?: string | null
          decoy_x?: number
          expires_at?: string
          failed?: boolean
          id?: string
          piece_size?: number | null
          piece_y?: number
          shape?: string | null
          used_at?: string | null
        }
        Relationships: []
      }
      telegram_chat_archives: {
        Row: {
          chat_id: number
          created_at: string
          enabled_at: string
          id: string
          is_enabled: boolean
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          created_at?: string
          enabled_at?: string
          id?: string
          is_enabled?: boolean
        }
        Update: {
          chat_id?: number
          created_at?: string
          enabled_at?: string
          id?: string
          is_enabled?: boolean
        }
        Relationships: []
      }
      telegram_config: {
        Row: {
          admin_chat_id: string | null
          announcements_token: string | null
          announcements_username: string | null
          announcements_webhook_secret: string | null
          backup_bot_enabled: boolean
          backup_bot_token_encrypted: string | null
          bot_name: string | null
          bot_token_encrypted: string | null
          bot_username: string | null
          donation_amounts: NonNullable<Json>
          donation_max: number
          donation_min: number
          donation_thanks_text: string | null
          donation_welcome_text: string | null
          donations_enabled: boolean
          id: number
          is_connected: boolean
          site_base_url: string | null
          support_bot_enabled: boolean
          support_bot_name: string | null
          support_bot_token_encrypted: string | null
          support_bot_username: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          admin_chat_id?: string | null
          announcements_token?: string | null
          announcements_username?: string | null
          announcements_webhook_secret?: string | null
          backup_bot_enabled?: boolean
          backup_bot_token_encrypted?: string | null
          bot_name?: string | null
          bot_token_encrypted?: string | null
          bot_username?: string | null
          donation_amounts?: NonNullable<Json>
          donation_max?: number
          donation_min?: number
          donation_thanks_text?: string | null
          donation_welcome_text?: string | null
          donations_enabled?: boolean
          id: number
          is_connected?: boolean
          site_base_url?: string | null
          support_bot_enabled?: boolean
          support_bot_name?: string | null
          support_bot_token_encrypted?: string | null
          support_bot_username?: string | null
          updated_at?: string
        }
        Update: {
          admin_chat_id?: string | null
          announcements_token?: string | null
          announcements_username?: string | null
          announcements_webhook_secret?: string | null
          backup_bot_enabled?: boolean
          backup_bot_token_encrypted?: string | null
          bot_name?: string | null
          bot_token_encrypted?: string | null
          bot_username?: string | null
          donation_amounts?: NonNullable<Json>
          donation_max?: number
          donation_min?: number
          donation_thanks_text?: string | null
          donation_welcome_text?: string | null
          donations_enabled?: boolean
          id?: number
          is_connected?: boolean
          site_base_url?: string | null
          support_bot_enabled?: boolean
          support_bot_name?: string | null
          support_bot_token_encrypted?: string | null
          support_bot_username?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      telegram_contact_links: {
        Row: {
          category_ids: string[]
          created_at: string
          id: string
          is_active: boolean
          label: string
          platform: string
          sort_order: number
          telegram_url: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category_ids?: string[]
          created_at?: string
          id?: string
          is_active?: boolean
          label: string
          platform?: string
          sort_order?: number
          telegram_url: string
          updated_at?: string
        }
        Update: {
          category_ids?: string[]
          created_at?: string
          id?: string
          is_active?: boolean
          label?: string
          platform?: string
          sort_order?: number
          telegram_url?: string
          updated_at?: string
        }
        Relationships: []
      }
      telegram_group_messages: {
        Row: {
          chat_id: number
          created_at: string
          id: string
          message_id: number
          sent_at: string
          user_id: number
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          created_at?: string
          id?: string
          message_id: number
          sent_at?: string
          user_id: number
        }
        Update: {
          chat_id?: number
          created_at?: string
          id?: string
          message_id?: number
          sent_at?: string
          user_id?: number
        }
        Relationships: []
      }
      telegram_group_welcome_log: {
        Row: {
          chat_id: number
          sent_at: string
          telegram_id: number
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          sent_at?: string
          telegram_id: number
        }
        Update: {
          chat_id?: number
          sent_at?: string
          telegram_id?: number
        }
        Relationships: []
      }
      telegram_groups: {
        Row: {
          allowed_command_users: number[]
          allowed_command_users_meta: NonNullable<Json>
          announcements_is_admin: boolean
          announcements_present: boolean
          announcements_status: string | null
          announcements_updated_at: string | null
          bot_status: string
          chat_id: number
          chat_type: string
          enabled_chat_commands: NonNullable<Json>
          first_seen_at: string
          id: string
          last_seen_at: string
          last_welcome_message_id: number | null
          left_at: string | null
          member_count: number | null
          moderation_settings: NonNullable<Json>
          title: string | null
          username: string | null
          welcome_last_status: Json | null
        }
        ComputedFields: never
        Insert: {
          allowed_command_users?: number[]
          allowed_command_users_meta?: NonNullable<Json>
          announcements_is_admin?: boolean
          announcements_present?: boolean
          announcements_status?: string | null
          announcements_updated_at?: string | null
          bot_status?: string
          chat_id: number
          chat_type?: string
          enabled_chat_commands?: NonNullable<Json>
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          last_welcome_message_id?: number | null
          left_at?: string | null
          member_count?: number | null
          moderation_settings?: NonNullable<Json>
          title?: string | null
          username?: string | null
          welcome_last_status?: Json | null
        }
        Update: {
          allowed_command_users?: number[]
          allowed_command_users_meta?: NonNullable<Json>
          announcements_is_admin?: boolean
          announcements_present?: boolean
          announcements_status?: string | null
          announcements_updated_at?: string | null
          bot_status?: string
          chat_id?: number
          chat_type?: string
          enabled_chat_commands?: NonNullable<Json>
          first_seen_at?: string
          id?: string
          last_seen_at?: string
          last_welcome_message_id?: number | null
          left_at?: string | null
          member_count?: number | null
          moderation_settings?: NonNullable<Json>
          title?: string | null
          username?: string | null
          welcome_last_status?: Json | null
        }
        Relationships: []
      }
      telegram_interactions: {
        Row: {
          ban_reason: string | null
          ban_until: string | null
          banned_at: string | null
          bot_cleanup_message_ids: number[] | null
          bot_source: string
          captcha_verified_at: string | null
          chat_id: number
          donation_awaiting_amount_at: string | null
          first_name: string | null
          first_seen_at: string
          id: string
          is_banned: boolean
          language_code: string | null
          last_ip: string | null
          last_ip_at: string | null
          last_message_id: number | null
          last_name: string | null
          last_seen_at: string
          last_user_agent: string | null
          message_count: number
          photo_fetched_at: string | null
          photo_url: string | null
          referral_code: string | null
          referred_at: string | null
          referred_by_chat_id: number | null
          referred_by_user_id: string | null
          tg_referred_at: string | null
          used_announcements_bot: boolean
          used_backup_bot: boolean
          used_main_bot: boolean
          username: string | null
        }
        ComputedFields: never
        Insert: {
          ban_reason?: string | null
          ban_until?: string | null
          banned_at?: string | null
          bot_cleanup_message_ids?: number[] | null
          bot_source?: string
          captcha_verified_at?: string | null
          chat_id: number
          donation_awaiting_amount_at?: string | null
          first_name?: string | null
          first_seen_at?: string
          id?: string
          is_banned?: boolean
          language_code?: string | null
          last_ip?: string | null
          last_ip_at?: string | null
          last_message_id?: number | null
          last_name?: string | null
          last_seen_at?: string
          last_user_agent?: string | null
          message_count?: number
          photo_fetched_at?: string | null
          photo_url?: string | null
          referral_code?: string | null
          referred_at?: string | null
          referred_by_chat_id?: number | null
          referred_by_user_id?: string | null
          tg_referred_at?: string | null
          used_announcements_bot?: boolean
          used_backup_bot?: boolean
          used_main_bot?: boolean
          username?: string | null
        }
        Update: {
          ban_reason?: string | null
          ban_until?: string | null
          banned_at?: string | null
          bot_cleanup_message_ids?: number[] | null
          bot_source?: string
          captcha_verified_at?: string | null
          chat_id?: number
          donation_awaiting_amount_at?: string | null
          first_name?: string | null
          first_seen_at?: string
          id?: string
          is_banned?: boolean
          language_code?: string | null
          last_ip?: string | null
          last_ip_at?: string | null
          last_message_id?: number | null
          last_name?: string | null
          last_seen_at?: string
          last_user_agent?: string | null
          message_count?: number
          photo_fetched_at?: string | null
          photo_url?: string | null
          referral_code?: string | null
          referred_at?: string | null
          referred_by_chat_id?: number | null
          referred_by_user_id?: string | null
          tg_referred_at?: string | null
          used_announcements_bot?: boolean
          used_backup_bot?: boolean
          used_main_bot?: boolean
          username?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "telegram_interactions_referred_by_user_id_fkey"
            columns: ["referred_by_user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_media_file_ids: {
        Row: {
          bot_token_hash: string
          bucket: string
          created_at: string
          file_id: string
          id: string
          media_type: string
          path: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bot_token_hash: string
          bucket: string
          created_at?: string
          file_id: string
          id?: string
          media_type: string
          path: string
          updated_at?: string
        }
        Update: {
          bot_token_hash?: string
          bucket?: string
          created_at?: string
          file_id?: string
          id?: string
          media_type?: string
          path?: string
          updated_at?: string
        }
        Relationships: []
      }
      telegram_point_gifts: {
        Row: {
          chat_id: number
          claimed_at: string | null
          claimed_by_user_id: string | null
          claimed_by_username: string | null
          code: string
          created_at: string
          created_by_tg_id: number | null
          created_by_username: string | null
          expires_at: string
          id: string
          message_id: number | null
          points: number
          status: string
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          claimed_at?: string | null
          claimed_by_user_id?: string | null
          claimed_by_username?: string | null
          code: string
          created_at?: string
          created_by_tg_id?: number | null
          created_by_username?: string | null
          expires_at?: string
          id?: string
          message_id?: number | null
          points: number
          status?: string
        }
        Update: {
          chat_id?: number
          claimed_at?: string | null
          claimed_by_user_id?: string | null
          claimed_by_username?: string | null
          code?: string
          created_at?: string
          created_by_tg_id?: number | null
          created_by_username?: string | null
          expires_at?: string
          id?: string
          message_id?: number | null
          points?: number
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "telegram_point_gifts_claimed_by_user_id_fkey"
            columns: ["claimed_by_user_id"]
            isOneToOne: false
            referencedRelation: "app_users"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_reachability_jobs: {
        Row: {
          bot: string
          created_at: string
          error: string | null
          id: string
          reachable: number
          status: string
          tested: number
          total: number
          unreachable: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          bot?: string
          created_at?: string
          error?: string | null
          id?: string
          reachable?: number
          status?: string
          tested?: number
          total?: number
          unreachable?: number
          updated_at?: string
        }
        Update: {
          bot?: string
          created_at?: string
          error?: string | null
          id?: string
          reachable?: number
          status?: string
          tested?: number
          total?: number
          unreachable?: number
          updated_at?: string
        }
        Relationships: []
      }
      telegram_review_sessions: {
        Row: {
          chat_id: number
          expires_at: string
          message_id: number | null
          page: number
          product_id: string | null
          rating: number | null
          step: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          expires_at?: string
          message_id?: number | null
          page?: number
          product_id?: string | null
          rating?: number | null
          step?: string
          updated_at?: string
        }
        Update: {
          chat_id?: number
          expires_at?: string
          message_id?: number | null
          page?: number
          product_id?: string | null
          rating?: number | null
          step?: string
          updated_at?: string
        }
        Relationships: []
      }
      telegram_saved_messages: {
        Row: {
          body: string
          chat_id: number
          created_at: string
          id: string
          name: string
          photo_file_id: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          body?: string
          chat_id: number
          created_at?: string
          id?: string
          name: string
          photo_file_id?: string | null
          updated_at?: string
        }
        Update: {
          body?: string
          chat_id?: number
          created_at?: string
          id?: string
          name?: string
          photo_file_id?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      telegram_secretary_profiles: {
        Row: {
          auto_reply: string | null
          bot_name: string | null
          bot_token_encrypted: string | null
          bot_username: string | null
          bot_webhook_ok: boolean
          code: string | null
          created_at: string
          display_name: string
          id: string
          is_active: boolean
          is_default: boolean
          notes: string | null
          telegram_id: number | null
          updated_at: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          auto_reply?: string | null
          bot_name?: string | null
          bot_token_encrypted?: string | null
          bot_username?: string | null
          bot_webhook_ok?: boolean
          code?: string | null
          created_at?: string
          display_name: string
          id?: string
          is_active?: boolean
          is_default?: boolean
          notes?: string | null
          telegram_id?: number | null
          updated_at?: string
          username?: string | null
        }
        Update: {
          auto_reply?: string | null
          bot_name?: string | null
          bot_token_encrypted?: string | null
          bot_username?: string | null
          bot_webhook_ok?: boolean
          code?: string | null
          created_at?: string
          display_name?: string
          id?: string
          is_active?: boolean
          is_default?: boolean
          notes?: string | null
          telegram_id?: number | null
          updated_at?: string
          username?: string | null
        }
        Relationships: []
      }
      telegram_star_donations: {
        Row: {
          chat_id: number
          created_at: string
          id: string
          payload: string | null
          points_credited_at: string | null
          points_credited_user_id: string | null
          points_eligible: boolean
          stars: number
          telegram_payment_charge_id: string
          username: string | null
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          created_at?: string
          id?: string
          payload?: string | null
          points_credited_at?: string | null
          points_credited_user_id?: string | null
          points_eligible?: boolean
          stars: number
          telegram_payment_charge_id: string
          username?: string | null
        }
        Update: {
          chat_id?: number
          created_at?: string
          id?: string
          payload?: string | null
          points_credited_at?: string | null
          points_credited_user_id?: string | null
          points_eligible?: boolean
          stars?: number
          telegram_payment_charge_id?: string
          username?: string | null
        }
        Relationships: []
      }
      telegram_subscription_validations: {
        Row: {
          chat_id: number
          id: string
          target_chat_id: number
          validated_at: string
        }
        ComputedFields: never
        Insert: {
          chat_id: number
          id?: string
          target_chat_id: number
          validated_at?: string
        }
        Update: {
          chat_id?: number
          id?: string
          target_chat_id?: number
          validated_at?: string
        }
        Relationships: []
      }
      telegram_support_conversations: {
        Row: {
          business_connection_id: string | null
          chat_type: string
          contact_name: string | null
          contact_telegram_id: number
          contact_username: string | null
          created_at: string
          id: string
          is_archived: boolean
          is_blocked: boolean
          last_message_at: string
          last_message_preview: string | null
          owner_telegram_id: number | null
          profile_id: string | null
          unread_count: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          business_connection_id?: string | null
          chat_type?: string
          contact_name?: string | null
          contact_telegram_id: number
          contact_username?: string | null
          created_at?: string
          id?: string
          is_archived?: boolean
          is_blocked?: boolean
          last_message_at?: string
          last_message_preview?: string | null
          owner_telegram_id?: number | null
          profile_id?: string | null
          unread_count?: number
          updated_at?: string
        }
        Update: {
          business_connection_id?: string | null
          chat_type?: string
          contact_name?: string | null
          contact_telegram_id?: number
          contact_username?: string | null
          created_at?: string
          id?: string
          is_archived?: boolean
          is_blocked?: boolean
          last_message_at?: string
          last_message_preview?: string | null
          owner_telegram_id?: number | null
          profile_id?: string | null
          unread_count?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "telegram_support_conversations_profile_id_fkey"
            columns: ["profile_id"]
            isOneToOne: false
            referencedRelation: "telegram_secretary_profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_support_messages: {
        Row: {
          body: string | null
          conversation_id: string
          created_at: string
          direction: string
          edited_at: string | null
          id: string
          is_deleted: boolean
          is_read: boolean
          media_file_id: string | null
          media_mime: string | null
          media_type: string | null
          media_url: string | null
          raw_update: Json | null
          reply_to_author: string | null
          reply_to_message_id: number | null
          reply_to_text: string | null
          sent_by: string | null
          telegram_message_id: number | null
        }
        ComputedFields: never
        Insert: {
          body?: string | null
          conversation_id: string
          created_at?: string
          direction: string
          edited_at?: string | null
          id?: string
          is_deleted?: boolean
          is_read?: boolean
          media_file_id?: string | null
          media_mime?: string | null
          media_type?: string | null
          media_url?: string | null
          raw_update?: Json | null
          reply_to_author?: string | null
          reply_to_message_id?: number | null
          reply_to_text?: string | null
          sent_by?: string | null
          telegram_message_id?: number | null
        }
        Update: {
          body?: string | null
          conversation_id?: string
          created_at?: string
          direction?: string
          edited_at?: string | null
          id?: string
          is_deleted?: boolean
          is_read?: boolean
          media_file_id?: string | null
          media_mime?: string | null
          media_type?: string | null
          media_url?: string | null
          raw_update?: Json | null
          reply_to_author?: string | null
          reply_to_message_id?: number | null
          reply_to_text?: string | null
          sent_by?: string | null
          telegram_message_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "telegram_support_messages_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "telegram_support_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_support_participants: {
        Row: {
          added_by: string | null
          conversation_id: string
          created_at: string
          id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          conversation_id: string
          created_at?: string
          id?: string
          user_id: string
        }
        Update: {
          added_by?: string | null
          conversation_id?: string
          created_at?: string
          id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "telegram_support_participants_conversation_id_fkey"
            columns: ["conversation_id"]
            isOneToOne: false
            referencedRelation: "telegram_support_conversations"
            referencedColumns: ["id"]
          },
        ]
      }
      telegram_user_notifications: {
        Row: {
          buttons: NonNullable<Json>
          created_at: string
          default_buttons: NonNullable<Json>
          default_template: string
          description: string
          event_key: string
          id: string
          is_enabled: boolean
          label: string
          message_template: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          buttons?: NonNullable<Json>
          created_at?: string
          default_buttons?: NonNullable<Json>
          default_template?: string
          description?: string
          event_key: string
          id?: string
          is_enabled?: boolean
          label: string
          message_template?: string
          updated_at?: string
        }
        Update: {
          buttons?: NonNullable<Json>
          created_at?: string
          default_buttons?: NonNullable<Json>
          default_template?: string
          description?: string
          event_key?: string
          id?: string
          is_enabled?: boolean
          label?: string
          message_template?: string
          updated_at?: string
        }
        Relationships: []
      }
      telegram_welcome: {
        Row: {
          announcements_captcha: boolean
          announcements_reception: boolean
          announcements_welcome_enabled: boolean
          backup_captcha_enabled: boolean
          backup_subscription_enabled: boolean
          backup_welcome_enabled: boolean
          buttons: NonNullable<Json>
          captcha_button_text: string | null
          captcha_enabled: boolean
          captcha_message: string
          captcha_mode: string | null
          captcha_validity_days: number | null
          id: number
          image_url: string | null
          main_subscription_enabled: boolean
          message_text: string
          subscription_bot_targets: NonNullable<Json>
          subscription_buttons: NonNullable<Json>
          subscription_chat_id: number | null
          subscription_chat_title: string | null
          subscription_enabled: boolean
          subscription_failed_message: string
          subscription_image_url: string | null
          subscription_invite_text: string
          subscription_join_button: string
          subscription_miniapp: boolean | null
          subscription_miniapp_enabled: boolean
          subscription_require_all: boolean
          subscription_success_message: string
          subscription_targets: NonNullable<Json>
          subscription_verify_button: string
          support_captcha: boolean
          support_reception: boolean
          support_welcome_enabled: boolean
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          announcements_captcha?: boolean
          announcements_reception?: boolean
          announcements_welcome_enabled?: boolean
          backup_captcha_enabled?: boolean
          backup_subscription_enabled?: boolean
          backup_welcome_enabled?: boolean
          buttons?: NonNullable<Json>
          captcha_button_text?: string | null
          captcha_enabled?: boolean
          captcha_message?: string
          captcha_mode?: string | null
          captcha_validity_days?: number | null
          id: number
          image_url?: string | null
          main_subscription_enabled?: boolean
          message_text?: string
          subscription_bot_targets?: NonNullable<Json>
          subscription_buttons?: NonNullable<Json>
          subscription_chat_id?: number | null
          subscription_chat_title?: string | null
          subscription_enabled?: boolean
          subscription_failed_message?: string
          subscription_image_url?: string | null
          subscription_invite_text?: string
          subscription_join_button?: string
          subscription_miniapp?: boolean | null
          subscription_miniapp_enabled?: boolean
          subscription_require_all?: boolean
          subscription_success_message?: string
          subscription_targets?: NonNullable<Json>
          subscription_verify_button?: string
          support_captcha?: boolean
          support_reception?: boolean
          support_welcome_enabled?: boolean
          updated_at?: string
        }
        Update: {
          announcements_captcha?: boolean
          announcements_reception?: boolean
          announcements_welcome_enabled?: boolean
          backup_captcha_enabled?: boolean
          backup_subscription_enabled?: boolean
          backup_welcome_enabled?: boolean
          buttons?: NonNullable<Json>
          captcha_button_text?: string | null
          captcha_enabled?: boolean
          captcha_message?: string
          captcha_mode?: string | null
          captcha_validity_days?: number | null
          id?: number
          image_url?: string | null
          main_subscription_enabled?: boolean
          message_text?: string
          subscription_bot_targets?: NonNullable<Json>
          subscription_buttons?: NonNullable<Json>
          subscription_chat_id?: number | null
          subscription_chat_title?: string | null
          subscription_enabled?: boolean
          subscription_failed_message?: string
          subscription_image_url?: string | null
          subscription_invite_text?: string
          subscription_join_button?: string
          subscription_miniapp?: boolean | null
          subscription_miniapp_enabled?: boolean
          subscription_require_all?: boolean
          subscription_success_message?: string
          subscription_targets?: NonNullable<Json>
          subscription_verify_button?: string
          support_captcha?: boolean
          support_reception?: boolean
          support_welcome_enabled?: boolean
          updated_at?: string
        }
        Relationships: []
      }
      theme_palettes: {
        Row: {
          accent: string
          background: string
          border: string
          card: string
          card_foreground: string
          created_at: string
          destructive: string
          destructive_foreground: string
          foreground: string
          glow_blue: string
          glow_violet: string
          gradient_from: string
          gradient_to: string
          id: string
          is_builtin: boolean
          is_default: boolean
          muted: string
          muted_foreground: string
          name: string
          popover: string
          popover_foreground: string
          primary_color: string
          primary_foreground: string
          secondary: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accent: string
          background: string
          border: string
          card?: string
          card_foreground?: string
          created_at?: string
          destructive?: string
          destructive_foreground?: string
          foreground: string
          glow_blue: string
          glow_violet: string
          gradient_from: string
          gradient_to: string
          id?: string
          is_builtin?: boolean
          is_default?: boolean
          muted: string
          muted_foreground: string
          name: string
          popover?: string
          popover_foreground?: string
          primary_color: string
          primary_foreground: string
          secondary: string
          updated_at?: string
        }
        Update: {
          accent?: string
          background?: string
          border?: string
          card?: string
          card_foreground?: string
          created_at?: string
          destructive?: string
          destructive_foreground?: string
          foreground?: string
          glow_blue?: string
          glow_violet?: string
          gradient_from?: string
          gradient_to?: string
          id?: string
          is_builtin?: boolean
          is_default?: boolean
          muted?: string
          muted_foreground?: string
          name?: string
          popover?: string
          popover_foreground?: string
          primary_color?: string
          primary_foreground?: string
          secondary?: string
          updated_at?: string
        }
        Relationships: []
      }
      theme_settings: {
        Row: {
          accent: string
          background: string
          border: string
          card: string | null
          card_foreground: string | null
          destructive: string | null
          destructive_foreground: string | null
          foreground: string
          glow_blue: string
          glow_violet: string
          gradient_from: string
          gradient_to: string
          id: number
          muted: string
          muted_foreground: string
          popover: string | null
          popover_foreground: string | null
          primary_color: string
          primary_foreground: string
          secondary: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          accent?: string
          background?: string
          border?: string
          card?: string | null
          card_foreground?: string | null
          destructive?: string | null
          destructive_foreground?: string | null
          foreground?: string
          glow_blue?: string
          glow_violet?: string
          gradient_from?: string
          gradient_to?: string
          id?: number
          muted?: string
          muted_foreground?: string
          popover?: string | null
          popover_foreground?: string | null
          primary_color?: string
          primary_foreground?: string
          secondary?: string
          updated_at?: string
        }
        Update: {
          accent?: string
          background?: string
          border?: string
          card?: string | null
          card_foreground?: string | null
          destructive?: string | null
          destructive_foreground?: string | null
          foreground?: string
          glow_blue?: string
          glow_violet?: string
          gradient_from?: string
          gradient_to?: string
          id?: number
          muted?: string
          muted_foreground?: string
          popover?: string | null
          popover_foreground?: string | null
          primary_color?: string
          primary_foreground?: string
          secondary?: string
          updated_at?: string
        }
        Relationships: []
      }
      themes: {
        Row: {
          description: string | null
          enabled: boolean
          id: string
          installed_at: string
          kind: string
          manifest: NonNullable<Json>
          name: string
          preview_url: string | null
          slug: string
          source_url: string | null
          updated_at: string
          version: string
        }
        ComputedFields: never
        Insert: {
          description?: string | null
          enabled?: boolean
          id?: string
          installed_at?: string
          kind?: string
          manifest?: NonNullable<Json>
          name: string
          preview_url?: string | null
          slug: string
          source_url?: string | null
          updated_at?: string
          version?: string
        }
        Update: {
          description?: string | null
          enabled?: boolean
          id?: string
          installed_at?: string
          kind?: string
          manifest?: NonNullable<Json>
          name?: string
          preview_url?: string | null
          slug?: string
          source_url?: string | null
          updated_at?: string
          version?: string
        }
        Relationships: []
      }
      ticket_messages: {
        Row: {
          created_at: string
          edited_at: string | null
          encrypted_content: string
          id: string
          sender_id: string
          sender_type: string
          ticket_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          edited_at?: string | null
          encrypted_content: string
          id?: string
          sender_id: string
          sender_type?: string
          ticket_id: string
        }
        Update: {
          created_at?: string
          edited_at?: string | null
          encrypted_content?: string
          id?: string
          sender_id?: string
          sender_type?: string
          ticket_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_messages_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      ticket_participants: {
        Row: {
          added_by: string | null
          created_at: string
          id: string
          role: string
          ticket_id: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          added_by?: string | null
          created_at?: string
          id?: string
          role?: string
          ticket_id: string
          user_id: string
        }
        Update: {
          added_by?: string | null
          created_at?: string
          id?: string
          role?: string
          ticket_id?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ticket_participants_ticket_id_fkey"
            columns: ["ticket_id"]
            isOneToOne: false
            referencedRelation: "support_tickets"
            referencedColumns: ["id"]
          },
        ]
      }
      ton_invoices: {
        Row: {
          amount_eur: number
          confirmations: number
          confirmed_at: string | null
          created_at: string
          credited_at: string | null
          derivation_index: number
          expires_at: string
          id: string
          memo: string
          pending_order_id: string | null
          status: string
          ton_address: string
          ton_amount: string
          ton_eur_rate: number
          txid: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_eur: number
          confirmations?: number
          confirmed_at?: string | null
          created_at?: string
          credited_at?: string | null
          derivation_index?: number
          expires_at?: string
          id?: string
          memo: string
          pending_order_id?: string | null
          status?: string
          ton_address: string
          ton_amount?: string
          ton_eur_rate?: number
          txid?: string | null
          user_id: string
        }
        Update: {
          amount_eur?: number
          confirmations?: number
          confirmed_at?: string | null
          created_at?: string
          credited_at?: string | null
          derivation_index?: number
          expires_at?: string
          id?: string
          memo?: string
          pending_order_id?: string | null
          status?: string
          ton_address?: string
          ton_amount?: string
          ton_eur_rate?: number
          txid?: string | null
          user_id?: string
        }
        Relationships: []
      }
      ton_wallet: {
        Row: {
          address: string | null
          created_at: string
          id: number
          next_derivation_index: number
          private_key_encrypted: string | null
          public_key: string | null
          seed_encrypted: string | null
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          address?: string | null
          created_at?: string
          id?: number
          next_derivation_index?: number
          private_key_encrypted?: string | null
          public_key?: string | null
          seed_encrypted?: string | null
          updated_at?: string
        }
        Update: {
          address?: string | null
          created_at?: string
          id?: number
          next_derivation_index?: number
          private_key_encrypted?: string | null
          public_key?: string | null
          seed_encrypted?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      ton_withdrawals: {
        Row: {
          admin_user_id: string
          admin_username: string
          created_at: string
          destination: string
          id: string
          results: NonNullable<Json>
          success_count: number
          total_sent_ton: string
          tx_count: number
        }
        ComputedFields: never
        Insert: {
          admin_user_id: string
          admin_username: string
          created_at?: string
          destination: string
          id?: string
          results?: NonNullable<Json>
          success_count?: number
          total_sent_ton?: string
          tx_count?: number
        }
        Update: {
          admin_user_id?: string
          admin_username?: string
          created_at?: string
          destination?: string
          id?: string
          results?: NonNullable<Json>
          success_count?: number
          total_sent_ton?: string
          tx_count?: number
        }
        Relationships: []
      }
      user_session_events: {
        Row: {
          created_at: string
          id: string
          session_id: string
          source: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          session_id: string
          source?: string
        }
        Update: {
          created_at?: string
          id?: string
          session_id?: string
          source?: string
        }
        Relationships: []
      }
      user_session_history: {
        Row: {
          device_encrypted: string | null
          device_hash: string | null
          first_seen_at: string
          fp_audio_hash: string | null
          fp_canvas_hash: string | null
          fp_combined_hash: string | null
          fp_webgl_hash: string | null
          hardware_hash: string | null
          id: string
          ip_encrypted: string
          ip_hash: string
          last_seen_at: string
          seen_count: number
          shared_hw_index: string | null
          shared_ip_index: string | null
          shared_model_index: string | null
          source: string | null
          subject_key: string
          telegram_chat_id: number | null
          ua_hash: string
          user_agent_encrypted: string | null
          user_id: string | null
          visitor_uid: string | null
        }
        ComputedFields: never
        Insert: {
          device_encrypted?: string | null
          device_hash?: string | null
          first_seen_at?: string
          fp_audio_hash?: string | null
          fp_canvas_hash?: string | null
          fp_combined_hash?: string | null
          fp_webgl_hash?: string | null
          hardware_hash?: string | null
          id?: string
          ip_encrypted: string
          ip_hash: string
          last_seen_at?: string
          seen_count?: number
          shared_hw_index?: string | null
          shared_ip_index?: string | null
          shared_model_index?: string | null
          source?: string | null
          subject_key: string
          telegram_chat_id?: number | null
          ua_hash?: string
          user_agent_encrypted?: string | null
          user_id?: string | null
          visitor_uid?: string | null
        }
        Update: {
          device_encrypted?: string | null
          device_hash?: string | null
          first_seen_at?: string
          fp_audio_hash?: string | null
          fp_canvas_hash?: string | null
          fp_combined_hash?: string | null
          fp_webgl_hash?: string | null
          hardware_hash?: string | null
          id?: string
          ip_encrypted?: string
          ip_hash?: string
          last_seen_at?: string
          seen_count?: number
          shared_hw_index?: string | null
          shared_ip_index?: string | null
          shared_model_index?: string | null
          source?: string | null
          subject_key?: string
          telegram_chat_id?: number | null
          ua_hash?: string
          user_agent_encrypted?: string | null
          user_id?: string | null
          visitor_uid?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      app_cron_jobs_status: { Args: Record<PropertyKey, never>; Returns: Json }
      automation_lease_claim: {
        Args: { p_name: string; p_seconds: number }
        Returns: boolean
      }
      automation_lease_release: { Args: { p_name: string }; Returns: undefined }
      backup_claim_job: {
        Args: { _history_id?: string; _lease_seconds?: number }
        Returns: Json
      }
      backup_defer_job: {
        Args: { _delay_seconds?: number; _job_id: string; _lease_token: string }
        Returns: Json
      }
      backup_finish_job: {
        Args: {
          _error?: string
          _job_id: string
          _lease_token: string
          _status: string
        }
        Returns: Json
      }
      backup_queue_schedule: { Args: Record<PropertyKey, never>; Returns: Json }
      backup_queue_unschedule: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      backup_renew_lease: {
        Args: { _job_id: string; _lease_seconds?: number; _lease_token: string }
        Returns: Json
      }
      backup_request_cancel: { Args: { _history_id: string }; Returns: Json }
      backup_schema_report: { Args: Record<PropertyKey, never>; Returns: Json }
      backup_start_job: {
        Args: { _kind: string; _started_by?: string }
        Returns: Json
      }
      claim_stored_keys: {
        Args: {
          p_order_id: string
          p_order_item_id: string
          p_qty: number
          p_user_id: string
          p_variant_id: string
        }
        Returns: number
      }
      claim_telegram_point_gift: {
        Args: { _code: string; _user_id: string }
        Returns: Json
      }
      claim_welcome_coupon: { Args: { _user_id: string }; Returns: Json }
      compact_automation_logs: { Args: { p_force?: boolean }; Returns: Json }
      confirm_btc_invoice: {
        Args: {
          p_amount_eur: number
          p_confirmations: number
          p_invoice_id: string
          p_txid: string
        }
        Returns: Json
      }
      confirm_crypto_invoice: {
        Args: {
          _table: string
          p_amount_eur: number
          p_confirmations: number
          p_invoice_id: string
          p_txid: string
        }
        Returns: Json
      }
      confirm_eth_invoice: {
        Args: {
          p_amount_eur: number
          p_confirmations: number
          p_invoice_id: string
          p_txid: string
        }
        Returns: Json
      }
      confirm_ltc_invoice: {
        Args: {
          p_amount_eur: number
          p_confirmations: number
          p_invoice_id: string
          p_txid: string
        }
        Returns: Json
      }
      confirm_ton_invoice: {
        Args: {
          p_amount_eur: number
          p_confirmations: number
          p_invoice_id: string
          p_txid: string
        }
        Returns: Json
      }
      credit_btcpay_invoice: { Args: { p_invoice_id: string }; Returns: Json }
      credit_recharge_invoice: {
        Args: { _table: string; p_invoice_id: string }
        Returns: Json
      }
      credit_star_donation_points: {
        Args: { p_chat_id: number }
        Returns: number
      }
      deliver_stored_keys: { Args: { p_order_id: string }; Returns: number }
      ensure_app_cron_jobs: {
        Args: {
          _anon_key?: string
          _functions_url?: string
          _site_url?: string
        }
        Returns: Json
      }
      exec_migration_sql: { Args: { p_sql: string }; Returns: undefined }
      expire_stale_pending_invoices: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      is_paypal_ff_transaction_id_used: {
        Args: { _exclude_order_id?: string; _transaction_id: string }
        Returns: boolean
      }
      kit_claim_schema_file: {
        Args: {
          p_filename: string
          p_lease_seconds?: number
          p_owner_token: string
        }
        Returns: boolean
      }
      kit_install_report: { Args: { p_base_url: string }; Returns: Json }
      kit_release_schema_file: {
        Args: { p_filename: string; p_owner_token: string }
        Returns: undefined
      }
      kit_retarget_cron_jobs: {
        Args: { p_base_url: string; p_dry_run?: boolean }
        Returns: Json
      }
      kit_schema_columns: {
        Args: Record<PropertyKey, never>
        Returns: {
          column_default: string
          column_name: string
          data_type: string
          is_nullable: boolean
          is_pk: boolean
          ordinal: number
          table_name: string
          udt_name: string
        }[]
      }
      kit_schema_objects: {
        Args: Record<PropertyKey, never>
        Returns: {
          kind: string
          name: string
          table_name: string
        }[]
      }
      kit_table_stats: {
        Args: Record<PropertyKey, never>
        Returns: {
          row_estimate: number
          table_name: string
          total_bytes: number
        }[]
      }
      list_public_tables: {
        Args: Record<PropertyKey, never>
        Returns: {
          table_name: string
        }[]
      }
      lottery_buy_tickets: {
        Args: { p_giveaway: string; p_tickets: number; p_user: string }
        Returns: Json
      }
      lottery_lock_draw: { Args: { p_giveaway: string }; Returns: boolean }
      normalize_paypal_ff_transaction_id: {
        Args: { _transaction_id: string }
        Returns: string
      }
      normalize_variant_label: { Args: { _label: string }; Returns: string }
      pmv2_blacklist_claim: { Args: { p_lease: number }; Returns: boolean }
      pmv2_blacklist_release: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      pmv2_blacklist_schedule: {
        Args: { p_api_key: string; p_domain: string }
        Returns: Json
      }
      pmv2_blacklist_unschedule: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      pmv2_chat_ban_claim: {
        Args: { p_chat_id: string; p_lease: number }
        Returns: boolean
      }
      pmv2_chat_ban_release: { Args: { p_chat_id: string }; Returns: undefined }
      pmv2_chat_ban_schedule: {
        Args: { p_api_key: string; p_domain: string }
        Returns: Json
      }
      pmv2_chat_ban_unschedule: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      redeem_recharge_coupon: {
        Args: { _code: string; _user_id: string }
        Returns: Json
      }
      reserve_paypal_ff_transaction_id: {
        Args: {
          _amount_eur?: number
          _order_id?: string
          _source?: string
          _transaction_id: string
          _user_id?: string
        }
        Returns: boolean
      }
      rocket_bankroll_adjust: {
        Args: { p_amount: number; p_note: string; p_type: string }
        Returns: Json
      }
      rocket_bankroll_move: {
        Args: {
          p_amount: number
          p_note: string
          p_round: string
          p_type: string
          p_user: string
        }
        Returns: number
      }
      rocket_cancel_bet: {
        Args: { p_round: string; p_user: string }
        Returns: Json
      }
      rocket_cashout: {
        Args: { p_round: string; p_user: string }
        Returns: Json
      }
      rocket_crash_from_hash: {
        Args: { p_edge: number; p_hash: string }
        Returns: number
      }
      rocket_place_bet: {
        Args: {
          p_amount: number
          p_auto: number
          p_round: string
          p_user: string
          p_username: string
        }
        Returns: Json
      }
      rocket_settle_round: { Args: { p_round: string }; Returns: undefined }
      rocket_tick: {
        Args: { p_crash: number; p_hash: string; p_seed: string }
        Returns: Json
      }
      track_telegram_interaction: {
        Args: {
          p_chat_id: number
          p_first_name?: string
          p_language_code?: string
          p_last_name?: string
          p_username?: string
        }
        Returns: undefined
      }
      variant_label_tail: { Args: { _label: string }; Returns: string }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
