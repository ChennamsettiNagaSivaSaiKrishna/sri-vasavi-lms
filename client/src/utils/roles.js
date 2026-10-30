// Role display names. Seeded with the built-in roles; replaced by the server list (including roles the admin adds later) after sign-in.
export const ROLE_LABEL = { management: 'Management', principal: 'Principal', hod: 'Head of Department', faculty: 'Faculty', student: 'Student', admin: 'Admin' };
export const roleLabel = (r) => ROLE_LABEL[r] || r;
