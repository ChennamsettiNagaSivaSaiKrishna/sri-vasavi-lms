const db = require('../config/db');

const Note = {
  list: (studentId, topicId) => db.query('SELECT id, ts_sec AS t, body AS text FROM topic_notes WHERE student_id = ? AND topic_id = ? ORDER BY ts_sec, id', [studentId, topicId]),
  add: async (studentId, topicId, t, text) => {
    const r = await db.query('INSERT INTO topic_notes (student_id, topic_id, ts_sec, body) VALUES (?,?,?,?)', [studentId, topicId, t, text]);
    return r.insertId;
  },
  remove: (studentId, id) => db.query('DELETE FROM topic_notes WHERE id = ? AND student_id = ?', [id, studentId]),
};

module.exports = Note;
