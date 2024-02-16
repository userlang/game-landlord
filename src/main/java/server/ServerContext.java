package server;

import org.omg.CORBA.INTERNAL;
import org.omg.CORBA.MARSHAL;
import poker.entity.ClientSide;
import poker.entity.Room;

import java.util.Map;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * 上下文类
 */
public class ServerContext {

    //端口
    public static int port=1024;

    //存储房间的集合
    public final static Map<Integer, Room> ROOM_MAP=new ConcurrentSkipListMap<>();

    //存储客户端列表集合
    public final static Map<Integer, ClientSide> CLIENT_SIDE_MAP=new ConcurrentSkipListMap<>();

    //通道di 和 对应的递增数字 集合
    public final static Map<String,Integer>  CHANNEL_ID_MAP=new ConcurrentHashMap<>();

    //客户端id
    private final static AtomicInteger CLIENT_ATOMIC_ID = new AtomicInteger(1);

    //服务端id
    private final static AtomicInteger SERVER_ATOMIC_ID = new AtomicInteger(1);


    public final static int getClientId() {
        return CLIENT_ATOMIC_ID.getAndIncrement();
    }

    public final static int getServerId() {
        return SERVER_ATOMIC_ID.getAndIncrement();
    }


    //线程池
    public final static ThreadPoolExecutor THREAD_EXCUTER = new ThreadPoolExecutor(500, 500, 0, TimeUnit.MILLISECONDS,
            new LinkedBlockingQueue<Runnable>());


    //按照Id 获取房间，并且更新(刷新/访问)时间
    public static Room getRoomId(int id){

         Room room = ROOM_MAP.get(id);
        if(null!=room){
            room.setLastFlushTime(System.currentTimeMillis());
        }
        return room;
    }
    //获取房间
    public static Map<Integer, Room> getRoomMap() {
        return ROOM_MAP;
    }

    //删除房间
    public static Room removeRoom(int id) {
        return ROOM_MAP.remove(id);
    }

    //添加房间
    public static Room addRoom(Room room) {
        return ROOM_MAP.put(room.getId(), room);
    }















}
