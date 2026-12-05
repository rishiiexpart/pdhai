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
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      chapter_notes: {
        Row: {
          batch_id: string | null
          board: string | null
          chapter: string
          class_level: string | null
          content: Json | null
          content_version: number
          created_at: string
          exam: string
          generation_error: string | null
          id: string
          language: string
          published_at: string | null
          reviewed_at: string | null
          status: string
          stream: string | null
          subject: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          batch_id?: string | null
          board?: string | null
          chapter: string
          class_level?: string | null
          content?: Json | null
          content_version?: number
          created_at?: string
          exam: string
          generation_error?: string | null
          id?: string
          language?: string
          published_at?: string | null
          reviewed_at?: string | null
          status?: string
          stream?: string | null
          subject: string
          updated_at?: string
        }
        Update: {
          batch_id?: string | null
          board?: string | null
          chapter?: string
          class_level?: string | null
          content?: Json | null
          content_version?: number
          created_at?: string
          exam?: string
          generation_error?: string | null
          id?: string
          language?: string
          published_at?: string | null
          reviewed_at?: string | null
          status?: string
          stream?: string | null
          subject?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "chapter_notes_batch_id_fkey"
            columns: ["batch_id"]
            isOneToOne: false
            referencedRelation: "notes_batches"
            referencedColumns: ["id"]
          },
        ]
      }
      notes_batches: {
        Row: {
          board: string | null
          class_level: string | null
          created_at: string
          exam: string
          id: string
          status: string
          stream: string | null
          subject: string
          title: string
          total_chapters: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          board?: string | null
          class_level?: string | null
          created_at?: string
          exam: string
          id?: string
          status?: string
          stream?: string | null
          subject: string
          title: string
          total_chapters?: number
          updated_at?: string
        }
        Update: {
          board?: string | null
          class_level?: string | null
          created_at?: string
          exam?: string
          id?: string
          status?: string
          stream?: string | null
          subject?: string
          title?: string
          total_chapters?: number
          updated_at?: string
        }
        Relationships: []
      }
      question_solutions: {
        Row: {
          cache_key: string
          created_at: string
          lease_token: string | null
          lease_until: string | null
          payload: Json | null
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          created_at?: string
          lease_token?: string | null
          lease_until?: string | null
          payload?: Json | null
        }
        Update: {
          cache_key?: string
          created_at?: string
          lease_token?: string | null
          lease_until?: string | null
          payload?: Json | null
        }
        Relationships: []
      }
      topic_lessons: {
        Row: {
          cache_key: string
          created_at: string
          lease_token: string | null
          lease_until: string | null
          payload: Json | null
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          created_at?: string
          lease_token?: string | null
          lease_until?: string | null
          payload?: Json | null
        }
        Update: {
          cache_key?: string
          created_at?: string
          lease_token?: string | null
          lease_until?: string | null
          payload?: Json | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_learning_cache: {
        Args: { p_key: string; p_kind: string; p_token: string }
        Returns: boolean
      }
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
