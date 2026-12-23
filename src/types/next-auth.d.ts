import type { DefaultSession } from "next-auth"
import type { Region } from "@/lib/region"

declare module "next-auth" {
    interface Session {
        user: {
            id: string
            role: string
            organizationId: string | null
            orgName: string | null
            plan: string | null
            region: Region | null
        } & DefaultSession["user"]
    }
}

declare module "next-auth/jwt" {
    interface JWT {
        id: string
        role: string
        organizationId?: string | null
        orgName?: string | null
        plan?: string | null
        region?: Region | null
    }
}
