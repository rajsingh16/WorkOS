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
      }
    }
  }
  
  export {};