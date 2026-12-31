declare global {
    namespace Express {
      interface Request {
        auth?: {
          userId: string;
        };
        
        organization?: {
          organizationId: string;
          role: "owner" | "admin" | "manager" | "member";
        };
        workspace?: {
          id: string;
          status: "active" | "archived";
        };
        projectStatus?: "active" | "completed" | "archived";
        projectId?: string;
      }
    }
  }
  
  export {};
